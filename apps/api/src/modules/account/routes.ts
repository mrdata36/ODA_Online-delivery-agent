import { json, raw, Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { passwordSchema } from '@oda/shared';
import type { Env } from '../../config/env.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { comparePassword, hashPassword } from '../../lib/password.js';
import { issueToken } from '../../lib/jwt.js';
import { comparePin, formatLockMessage, hashPin, PIN_LOCKOUT_MS, PIN_MAX_FAILED_ATTEMPTS } from '../../lib/pin.js';
import { assertValidImage, createStorage, MAX_IMAGE_BYTES, type StorageProvider } from '../../lib/storage.js';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { emitOrderEvent } from '../events/routes.js';

const MAX_AVATAR_BYTES = MAX_IMAGE_BYTES;

/**
 * URL-based avatar validation only. Base64 `data:` URLs are strictly rejected so
 * images are never stored inline in PostgreSQL.
 */
function isSafeAvatarUrl(val: string | null | undefined): boolean {
  if (!val) return true;
  if (/^data:/i.test(val)) return false;
  if (val.startsWith('/uploads/avatars/') && !val.includes('..')) {
    return val.length <= 256;
  }
  try {
    const parsed = new URL(val);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && val.length <= 1024;
  } catch {
    return false;
  }
}

const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
  avatarUrl: z.string().nullable().optional().refine(
    isSafeAvatarUrl,
    'Tumia URL ya picha au pakia picha kupitia POST /api/account/avatar (base64 hairuhusiwi).',
  ),
}).strict();

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).optional(),
  newPassword: passwordSchema,
}).strict();

const feedbackSchema = z.object({
  category: z.string().trim().min(2).max(80),
  message: z.string().trim().min(4).max(800),
}).strict();

const setPayoutPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN lazima iwe na tarakimu 4.'),
  currentPin: z.string().optional(),
}).strict();

const verifyPayoutPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN lazima iwe na tarakimu 4.'),
}).strict();

const verifySecretSchema = z.object({
  secret: z.string().min(4).max(128),
}).strict();

/**
 * Verifies a user's 4-digit payout PIN using HMAC-SHA256 pepper + bcrypt and enforces
 * a DB-backed 5-failed-attempts -> 15-minute lockout per user.
 */
export async function verifyUserPinWithLockout(
  db: PrismaClient,
  env: Env,
  userId: string,
  pin: string,
): Promise<void> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, payoutPinHash: true, pinFailedAttempts: true, pinLockedUntil: true },
  });
  if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
  if (!user.payoutPinHash) {
    throw new HttpError(400, 'PIN_NOT_SET', 'Hujaweka PIN ya malipo bado. Nenda Wasifu & Mipangilio kuiweka.');
  }

  const now = Date.now();
  if (user.pinLockedUntil && user.pinLockedUntil.getTime() > now) {
    throw new HttpError(429, 'PIN_LOCKED', formatLockMessage(user.pinLockedUntil, now));
  }

  const priorFailures = user.pinLockedUntil && user.pinLockedUntil.getTime() <= now
    ? 0
    : (user.pinFailedAttempts ?? 0);

  const ok = await comparePin(pin, user.payoutPinHash, env);
  if (ok) {
    if (priorFailures > 0 || user.pinLockedUntil) {
      await db.user.update({
        where: { id: user.id },
        data: { pinFailedAttempts: 0, pinLockedUntil: null },
      });
    }
    return;
  }

  const nextFailures = priorFailures + 1;
  if (nextFailures >= PIN_MAX_FAILED_ATTEMPTS) {
    const lockedUntil = new Date(now + PIN_LOCKOUT_MS);
    await db.user.update({
      where: { id: user.id },
      data: { pinFailedAttempts: nextFailures, pinLockedUntil: lockedUntil },
    });
    throw new HttpError(429, 'PIN_LOCKED', formatLockMessage(lockedUntil, now));
  }

  await db.user.update({
    where: { id: user.id },
    data: { pinFailedAttempts: nextFailures, pinLockedUntil: null },
  });
  const remaining = PIN_MAX_FAILED_ATTEMPTS - nextFailures;
  throw new HttpError(400, 'INVALID_PIN', `PIN si sahihi. Jaribu tena. Majaribio ${remaining} yamebaki.`);
}

export function accountRoutes(db: PrismaClient, env: Env, storage: StorageProvider = createStorage(env)) {
  const router = Router();
  const parseSmallJson = json({ limit: '16kb', inflate: false });
  const parseAvatarBinary = raw({
    type: ['image/*', 'application/octet-stream'],
    limit: MAX_AVATAR_BYTES + 1024,
  });

  router.use(requireAuth(db, env));

  router.get('/profile', asyncHandler(async (req, res) => {
    const user = await db.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true, fullName: true, phone: true, email: true, role: true,
        avatarUrl: true, payoutPinHash: true, payoutBlockedUntil: true,
      },
    });
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
    const hasPin = Boolean(user.payoutPinHash);
    send(res, {
      id: user.id,
      fullName: user.fullName,
      phone: user.phone,
      email: user.email,
      role: user.role,
      avatarUrl: user.avatarUrl,
      hasPin,
      hasPayoutPin: hasPin,
      authMethod: req.authMethod ?? null,
      payoutBlockedUntil: user.payoutBlockedUntil?.toISOString() ?? null,
    });
  }));

  router.patch('/profile', parseSmallJson, validate(profileSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof profileSchema>;
    const updated = await db.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: req.user!.id },
        data: {
          ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
          ...(body.email !== undefined ? { email: body.email } : {}),
          ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
        },
        select: {
          id: true, fullName: true, phone: true, email: true, role: true,
          avatarUrl: true, payoutPinHash: true, payoutBlockedUntil: true,
        },
      });
      if (body.avatarUrl !== undefined && user.role === 'VENDOR') {
        await tx.vendor.updateMany({ where: { ownerId: user.id }, data: { avatarUrl: body.avatarUrl } });
      }
      const hasPin = Boolean(user.payoutPinHash);
      return {
        id: user.id,
        fullName: user.fullName,
        phone: user.phone,
        email: user.email,
        role: user.role,
        avatarUrl: user.avatarUrl,
        hasPin,
        hasPayoutPin: hasPin,
        payoutBlockedUntil: user.payoutBlockedUntil?.toISOString() ?? null,
      };
    });
    send(res, updated);
  }));

  // Binary image upload -> StorageProvider (local/cloudinary); persists ONLY the resulting URL in DB.
  router.post('/avatar', parseAvatarBinary, asyncHandler(async (req, res) => {
    const { buffer, ext } = assertValidImage(req.body);
    const previous = await db.user.findUnique({ where: { id: req.user!.id }, select: { avatarUrl: true } });
    const avatarUrl = await storage.upload({ buffer, ext, folder: 'avatars', prefix: req.user!.id });

    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: req.user!.id }, data: { avatarUrl } });
      if (req.user!.role === 'VENDOR') {
        await tx.vendor.updateMany({ where: { ownerId: req.user!.id }, data: { avatarUrl } });
      }
    });

    void storage.remove(previous?.avatarUrl);

    send(res, { avatarUrl }, 201);
  }));

  router.get('/notifications', asyncHandler(async (req, res) => {
    const items = await db.userNotification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    send(res, items.map(n => ({
      id: n.id,
      title: n.title,
      message: n.message,
      category: n.category,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    })));
  }));

  router.post('/payout-pin', parseSmallJson, validate(setPayoutPinSchema), asyncHandler(async (req, res) => {
    const { pin, currentPin } = res.locals.validated as z.infer<typeof setPayoutPinSchema>;
    const user = await db.user.findUnique({ where: { id: req.user!.id }, select: { id: true, payoutPinHash: true } });
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
    // Only require and verify currentPin when a PIN already exists (hasPin === true).
    if (user.payoutPinHash) {
      if (!currentPin || !/^\d{4}$/.test(currentPin)) {
        throw new HttpError(400, 'CURRENT_PIN_REQUIRED', 'Ingiza PIN ya sasa kwanza.');
      }
      await verifyUserPinWithLockout(db, env, user.id, currentPin);
    }
    const payoutPinHash = await hashPin(pin, env);
    await db.user.update({
      where: { id: user.id },
      data: { payoutPinHash, pinFailedAttempts: 0, pinLockedUntil: null },
    });
    send(res, { saved: true, hasPin: true, hasPayoutPin: true });
  }));

  router.post('/payout-pin/verify', parseSmallJson, validate(verifyPayoutPinSchema), asyncHandler(async (req, res) => {
    const { pin } = res.locals.validated as z.infer<typeof verifyPayoutPinSchema>;
    await verifyUserPinWithLockout(db, env, req.user!.id, pin);
    send(res, { verified: true });
  }));

  router.post('/verify-secret', parseSmallJson, validate(verifySecretSchema), asyncHandler(async (req, res) => {
    const { secret } = res.locals.validated as z.infer<typeof verifySecretSchema>;
    const user = await db.user.findUnique({
      where: { id: req.user!.id },
      select: { payoutPinHash: true, passwordHash: true, pinLockedUntil: true },
    });
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');

    if (user.payoutPinHash && /^\d{4}$/.test(secret)) {
      try {
        await verifyUserPinWithLockout(db, env, req.user!.id, secret);
        send(res, { ok: true, method: 'PIN' as const });
        return;
      } catch (err) {
        if (err instanceof HttpError && err.code === 'PIN_LOCKED') throw err;
        // Fall through to password check only if it could match the account password.
      }
    }

    const pwdOk = await comparePassword(secret, user.passwordHash);
    if (pwdOk) {
      send(res, { ok: true, method: 'PASSWORD' as const });
      return;
    }

    throw new HttpError(400, 'INVALID_SECRET', 'PIN au nenosiri si sahihi. Jaribu tena.');
  }));

  router.post('/password', parseSmallJson, validate(changePasswordSchema), asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = res.locals.validated as z.infer<typeof changePasswordSchema>;
    const user = await db.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
    const canSetWithoutCurrent = req.authMethod === 'google' || req.authMethod === 'otp';
    if (currentPassword) {
      const ok = await comparePassword(currentPassword, user.passwordHash);
      if (!ok) throw new HttpError(400, 'INVALID_CREDENTIALS', 'Nenosiri la sasa si sahihi.');
    } else if (!canSetWithoutCurrent) {
      throw new HttpError(400, 'CURRENT_PASSWORD_REQUIRED', 'Ingiza nenosiri la sasa kwanza.');
    }
    const passwordHash = await hashPassword(newPassword, env.BCRYPT_ROUNDS);
    const updated = await db.user.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
      select: { id: true, role: true, tokenVersion: true },
    });
    const accessToken = issueToken(updated, env, 'password');
    send(res, { updated: true, authMethod: 'password' as const, accessToken });
  }));

  router.post('/feedback', parseSmallJson, validate(feedbackSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof feedbackSchema>;
    const ticket = await db.supportTicket.create({
      data: {
        reporterId: req.user!.id,
        reporterRole: req.user!.role,
        category: body.category,
        message: body.message,
      },
    });
    emitOrderEvent({ type: 'ticket.created', title: `Changamoto: ${body.category}`, message: body.message });
    send(res, { id: ticket.id, status: ticket.status }, 201);
  }));

  return router;
}
