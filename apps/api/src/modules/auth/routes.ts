import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { json, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pino } from 'pino';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { Env } from '../../config/env.js';
import { asyncHandler, errorBody, HttpError, send } from '../../lib/http.js';
import { issueToken } from '../../lib/jwt.js';
import { hashPin } from '../../lib/pin.js';
import { sendWhatsAppCode, sendWhatsAppSecurityNotice } from '../../lib/whatsapp.js';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { emitOrderEvent } from '../events/routes.js';
import { authController } from './controller.js';
import { googleAuthSchema, loginSchema, otpRequestSchema, otpVerifySchema, registerSchema, updateProfileSchema } from './schemas.js';
import type { AuthService } from './service.js';

const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_MS = 30_000;
const OTP_TTL_MS = 5 * 60_000;

const limiter = (limit: number, windowMs: number) => rateLimit({
  limit, windowMs, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json(errorBody(new HttpError(429, 'RATE_LIMITED', 'Umejaribu mara nyingi. Tafadhali subiri kidogo kisha jaribu tena.')));
  },
});

const pinResetConfirmSchema = z.object({
  otp: z.string().regex(/^\d{6}$/, 'OTP lazima iwe na tarakimu 6.'),
  newPin: z.string().regex(/^\d{4}$/, 'PIN mpya lazima iwe na tarakimu 4.'),
}).strict();

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 9 ? `+255 ••• ••• ${digits.slice(-3)}` : phone;
}

export function authRoutes(db: PrismaClient, env: Env, service: AuthService) {
  const router = Router();
  const controller = authController(service);
  const parseJson = json({ limit: '16kb', inflate: false });
  const logger = pino({ level: env.LOG_LEVEL });
  const hashResetCode = (key: string, code: string) =>
    createHmac('sha256', env.JWT_SECRET).update(`pin-reset:${key}:${code}`).digest('hex');
  const sameHash = (a: string, b: string) =>
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

  router.use(limiter(120, 60_000));
  router.post('/register', limiter(10, 15 * 60_000), parseJson, validate(registerSchema), controller.register);
  router.post('/login', limiter(20, 15 * 60_000), parseJson, validate(loginSchema), controller.login);
  router.post('/otp/request', limiter(10, 15 * 60_000), parseJson, validate(otpRequestSchema), controller.otpRequest);
  router.post('/otp/verify', limiter(30, 15 * 60_000), parseJson, validate(otpVerifySchema), controller.otpVerify);
  router.post('/google', limiter(20, 15 * 60_000), parseJson, validate(googleAuthSchema), controller.google);
  router.get('/me', requireAuth(db, env), controller.me);
  router.patch('/me', requireAuth(db, env), parseJson, validate(updateProfileSchema), controller.updateMe);

  // OTP-based Forgot / Reset 4-digit Payout PIN (30s resend cooldown, 5m TTL, max 5 attempts)
  router.post('/pin/reset/request', requireAuth(db, env), limiter(10, 15 * 60_000), asyncHandler(async (req, res) => {
    const user = req.user!;
    const key = `pin-reset:${user.phone}`;
    const now = new Date();
    const latest = await db.otpCode.findFirst({ where: { phone: key }, orderBy: { createdAt: 'desc' } });
    if (latest && now.getTime() - latest.createdAt.getTime() < OTP_RESEND_MS) {
      throw new HttpError(429, 'OTP_TOO_SOON', 'Subiri sekunde 30 kabla ya kuomba OTP nyingine.');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const [, record] = await db.$transaction([
      db.otpCode.updateMany({ where: { phone: key, consumedAt: null }, data: { consumedAt: now } }),
      db.otpCode.create({
        data: {
          phone: key,
          codeHash: hashResetCode(key, code),
          expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        },
      }),
    ]);
    try {
      await sendWhatsAppCode({ phone: user.phone, code }, env, logger);
    } catch (error) {
      await db.otpCode.delete({ where: { id: record.id } });
      throw error;
    }
    send(res, {
      expiresInSeconds: OTP_TTL_MS / 1000,
      resendInSeconds: OTP_RESEND_MS / 1000,
      maskedPhone: maskPhone(user.phone),
    });
  }));

  router.post('/pin/reset/confirm', requireAuth(db, env), limiter(20, 15 * 60_000), parseJson, validate(pinResetConfirmSchema), asyncHandler(async (req, res) => {
    const user = req.user!;
    const { otp, newPin } = res.locals.validated as z.infer<typeof pinResetConfirmSchema>;
    const key = `pin-reset:${user.phone}`;
    const record = await db.otpCode.findFirst({
      where: { phone: key, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!record || record.expiresAt.getTime() < Date.now()) {
      throw new HttpError(400, 'OTP_INVALID', 'OTP si sahihi au imeisha muda.');
    }
    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      await db.otpCode.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
      throw new HttpError(429, 'OTP_LOCKED', 'Umejaribu OTP isiyo sahihi mara 5. OTP imefutwa; omba OTP mpya.');
    }
    if (!sameHash(record.codeHash, hashResetCode(key, otp))) {
      const nextAttempts = record.attempts + 1;
      await db.otpCode.update({
        where: { id: record.id },
        data: {
          attempts: nextAttempts,
          ...(nextAttempts >= OTP_MAX_ATTEMPTS ? { consumedAt: new Date() } : {}),
        },
      });
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        throw new HttpError(429, 'OTP_LOCKED', 'Umejaribu OTP isiyo sahihi mara 5. OTP imefutwa; omba OTP mpya.');
      }
      const remaining = OTP_MAX_ATTEMPTS - nextAttempts;
      throw new HttpError(400, 'OTP_INVALID', `OTP si sahihi. Majaribio ${remaining} yamebaki.`);
    }

    const payoutPinHash = await hashPin(newPin, env);
    const holdHours = env.PIN_RESET_PAYOUT_HOLD_HOURS;
    const payoutBlockedUntil = new Date(Date.now() + holdHours * 3_600_000);
    const alertMessage = `PIN yako ya malipo imebadilishwa. Kwa usalama wako, maombi ya malipo yamesitishwa kwa saa ${holdHours} na vikao vingine vimefungwa.`;

    const updatedUser = await db.$transaction(async (tx) => {
      const claimed = await tx.otpCode.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new HttpError(400, 'OTP_INVALID', 'OTP tayari imetumika.');
      }
      const nextUser = await tx.user.update({
        where: { id: user.id },
        data: {
          payoutPinHash,
          pinFailedAttempts: 0,
          pinLockedUntil: null,
          payoutBlockedUntil,
          tokenVersion: { increment: 1 },
        },
        select: { id: true, role: true, tokenVersion: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'RESET_PAYOUT_PIN',
          targetType: 'User',
          targetId: user.id,
          details: `Reset via 6-digit OTP; payouts blocked ${holdHours}h; other sessions invalidated`,
        },
      });
      await tx.userNotification.create({
        data: {
          userId: user.id,
          title: 'PIN ya Malipo Imebadilishwa',
          message: alertMessage,
          category: 'alert',
        },
      });
      return nextUser;
    });

    const accessToken = issueToken(updatedUser, env);
    emitOrderEvent({
      type: 'order.updated',
      title: 'PIN ya Malipo Imebadilishwa',
      message: alertMessage,
    });
    void sendWhatsAppSecurityNotice({ phone: user.phone, message: `ODA: ${alertMessage}` }, env, logger);

    send(res, {
      ok: true,
      hasPin: true,
      hasPayoutPin: true,
      payoutBlockedUntil: payoutBlockedUntil.toISOString(),
      accessToken,
    });
  }));

  return router;
}
