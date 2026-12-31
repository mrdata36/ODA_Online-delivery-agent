import { createHmac, randomBytes } from 'node:crypto';
import request from 'supertest';
import { pino } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';
import { parseEnv, type Env } from '../src/config/env.js';
import { issueToken } from '../src/lib/jwt.js';
import { comparePassword, hashPassword } from '../src/lib/password.js';
import { pepperPin } from '../src/lib/pin.js';
import { sendWhatsAppCode } from '../src/lib/whatsapp.js';

type UserRow = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: 'CUSTOMER' | 'REFERRAL_AGENT' | 'VENDOR' | 'DELIVERY_AGENT' | 'ADMIN' | 'SUPER_ADMIN';
  isActive: boolean;
  passwordHash: string;
  avatarUrl: string | null;
  payoutPinHash: string | null;
  pinFailedAttempts: number;
  pinLockedUntil: Date | null;
  payoutBlockedUntil: Date | null;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
};

type OtpRow = {
  id: string;
  phone: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
};

type AuditRow = {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: string | null;
  createdAt: Date;
};

type NotificationRow = {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: string;
  readAt: Date | null;
  createdAt: Date;
};

function createMockDb(initialUser: UserRow) {
  const users = new Map<string, UserRow>([[initialUser.id, { ...initialUser }]]);
  const otps: OtpRow[] = [];
  const audits: AuditRow[] = [];
  const notifications: NotificationRow[] = [];
  const referralProfiles = new Map<string, { id: string; userId: string; code: string; isApproved: boolean }>([
    ['rp-1', { id: 'rp-1', userId: initialUser.id, code: 'TEST25', isApproved: true }],
  ]);
  const payouts: Array<{
    id: string;
    referralProfileId: string;
    amountTzs: number;
    paymentNetwork: string;
    paymentPhone: string;
    referenceNote: string | null;
    status: 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';
    createdAt: Date;
    updatedAt: Date;
  }> = [];

  const applyUserUpdate = (user: UserRow, data: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && 'increment' in (v as Record<string, unknown>)) {
        (user as Record<string, unknown>)[k] = Number((user as Record<string, unknown>)[k] ?? 0) + Number((v as { increment: number }).increment);
      } else {
        (user as Record<string, unknown>)[k] = v;
      }
    }
    user.updatedAt = new Date();
  };

  const pick = (obj: Record<string, unknown>, select?: Record<string, boolean>) => {
    if (!select) return { ...obj };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(select)) {
      if (v) out[k] = obj[k];
    }
    return out;
  };

  const tx = {
    user: {
      findUnique: async ({ where, select }: { where: { id?: string; phone?: string }; select?: Record<string, boolean> }) => {
        const u = where.id ? users.get(where.id) : Array.from(users.values()).find(x => x.phone === where.phone);
        return u ? pick(u as unknown as Record<string, unknown>, select) : null;
      },
      update: async ({ where, data, select }: { where: { id: string }; data: Record<string, unknown>; select?: Record<string, boolean> }) => {
        const u = users.get(where.id);
        if (!u) throw new Error('User not found');
        applyUserUpdate(u, data);
        return pick(u as unknown as Record<string, unknown>, select);
      },
    },
    vendor: {
      updateMany: async () => ({ count: 0 }),
    },
    otpCode: {
      findFirst: async ({ where }: { where: { phone: string; consumedAt?: null } }) => {
        const matches = otps
          .filter(o => o.phone === where.phone && (where.consumedAt === undefined || o.consumedAt === where.consumedAt))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matches[0] ? { ...matches[0] } : null;
      },
      create: async ({ data }: { data: { phone: string; codeHash: string; expiresAt: Date } }) => {
        const row: OtpRow = {
          id: `otp-${otps.length + 1}`,
          phone: data.phone,
          codeHash: data.codeHash,
          attempts: 0,
          expiresAt: data.expiresAt,
          consumedAt: null,
          createdAt: new Date(),
        };
        otps.push(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = otps.find(o => o.id === where.id);
        if (!row) throw new Error('OTP not found');
        Object.assign(row, data);
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: { id?: string; phone?: string; consumedAt?: null }; data: Record<string, unknown> }) => {
        let count = 0;
        for (const o of otps) {
          if (where.id && o.id !== where.id) continue;
          if (where.phone && o.phone !== where.phone) continue;
          if (where.consumedAt !== undefined && o.consumedAt !== where.consumedAt) continue;
          Object.assign(o, data);
          count += 1;
        }
        return { count };
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = otps.findIndex(o => o.id === where.id);
        if (idx >= 0) otps.splice(idx, 1);
      },
    },
    auditLog: {
      create: async ({ data }: { data: Omit<AuditRow, 'id' | 'createdAt'> }) => {
        const row: AuditRow = { id: `audit-${audits.length + 1}`, ...data, createdAt: new Date() };
        audits.push(row);
        return row;
      },
    },
    userNotification: {
      create: async ({ data }: { data: Omit<NotificationRow, 'id' | 'readAt' | 'createdAt'> }) => {
        const row: NotificationRow = { id: `notif-${notifications.length + 1}`, ...data, readAt: null, createdAt: new Date() };
        notifications.push(row);
        return row;
      },
      findMany: async ({ where }: { where: { userId: string } }) =>
        notifications.filter(n => n.userId === where.userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    },
    referralProfile: {
      findUnique: async ({ where }: { where: { userId: string } }) =>
        Array.from(referralProfiles.values()).find(p => p.userId === where.userId) ?? null,
    },
    commission: {
      updateMany: async () => ({ count: 0 }),
      groupBy: async () => [{ status: 'AVAILABLE', _sum: { amountTzs: 25_000 } }],
    },
    payoutRequest: {
      groupBy: async () => [],
      create: async ({ data }: { data: { referralProfileId: string; amountTzs: number; paymentNetwork: string; paymentPhone: string; status: 'REQUESTED' } }) => {
        const row = { id: `pay-${payouts.length + 1}`, ...data, referenceNote: null, createdAt: new Date(), updatedAt: new Date() };
        payouts.push(row);
        return row;
      },
    },
  };

  const db = {
    ...tx,
    $transaction: async <T>(arg: ((client: typeof tx) => Promise<T>) | Promise<T>[]) => {
      if (typeof arg === 'function') return arg(tx);
      return Promise.all(arg);
    },
  };

  return {
    db: db as unknown as PrismaClient,
    state: { users, otps, audits, notifications, payouts },
  };
}

const PIN_PEPPER = randomBytes(32).toString('hex');
const JWT_SECRET = randomBytes(32).toString('hex');
let env: Env;
let baseUser: UserRow;

beforeEach(async () => {
  env = parseEnv({
    DATABASE_URL: 'postgresql://oda:test@localhost:5432/oda',
    NODE_ENV: 'test',
    JWT_SECRET,
    PIN_PEPPER,
    PIN_RESET_PAYOUT_HOLD_HOURS: '24',
    BCRYPT_ROUNDS: '4',
    LOG_LEVEL: 'silent',
  });
  baseUser = {
    id: 'user-1',
    fullName: 'Test Agent',
    phone: '+255712345678',
    email: 'agent@oda.example',
    role: 'REFERRAL_AGENT',
    isActive: true,
    passwordHash: await hashPassword('StrongPass1', 4),
    avatarUrl: null,
    payoutPinHash: null,
    pinFailedAttempts: 0,
    pinLockedUntil: null,
    payoutBlockedUntil: null,
    tokenVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
});

describe('PIN security hardening', () => {
  it('allows first-time PIN setup without currentPin and hashes with HMAC(PIN_PEPPER)+bcrypt', async () => {
    const { db, state } = createMockDb(baseUser);
    const app = await createApp(db, env);
    const token = issueToken({ id: baseUser.id, role: baseUser.role, tokenVersion: 0 }, env);

    const res = await request(app)
      .post('/api/account/payout-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '4821' })
      .expect(200);

    expect(res.body.data).toMatchObject({ saved: true, hasPin: true, hasPayoutPin: true });
    const savedHash = state.users.get(baseUser.id)?.payoutPinHash;
    expect(savedHash).toBeTruthy();
    // Raw PIN must NOT match bcrypt directly; only peppered HMAC matches.
    expect(await comparePassword('4821', savedHash!)).toBe(false);
    expect(await comparePassword(pepperPin('4821', env), savedHash!)).toBe(true);
  });

  it('requires valid currentPin when changing an existing PIN', async () => {
    const { db } = createMockDb(baseUser);
    const app = await createApp(db, env);
    const token = issueToken({ id: baseUser.id, role: baseUser.role, tokenVersion: 0 }, env);

    await request(app).post('/api/account/payout-pin').set('Authorization', `Bearer ${token}`).send({ pin: '1234' }).expect(200);

    const missing = await request(app)
      .post('/api/account/payout-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '5678' })
      .expect(400);
    expect(missing.body.error.code).toBe('CURRENT_PIN_REQUIRED');

    const wrong = await request(app)
      .post('/api/account/payout-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPin: '0000', pin: '5678' })
      .expect(400);
    expect(wrong.body.error.code).toBe('INVALID_PIN');

    await request(app)
      .post('/api/account/payout-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPin: '1234', pin: '5678' })
      .expect(200);
  });

  it('locks PIN verification for 15 minutes after 5 failed attempts (DB-backed)', async () => {
    const { db, state } = createMockDb(baseUser);
    const app = await createApp(db, env);
    const token = issueToken({ id: baseUser.id, role: baseUser.role, tokenVersion: 0 }, env);

    await request(app).post('/api/account/payout-pin').set('Authorization', `Bearer ${token}`).send({ pin: '2468' }).expect(200);

    for (let i = 1; i <= 4; i += 1) {
      const r = await request(app)
        .post('/api/account/payout-pin/verify')
        .set('Authorization', `Bearer ${token}`)
        .send({ pin: '9999' })
        .expect(400);
      expect(r.body.error.code).toBe('INVALID_PIN');
    }

    const fifth = await request(app)
      .post('/api/account/payout-pin/verify')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '9999' })
      .expect(429);
    expect(fifth.body.error.code).toBe('PIN_LOCKED');
    expect(fifth.body.error.message).toMatch(/dakika\s+\d+/i);

    const lockedUser = state.users.get(baseUser.id)!;
    expect(lockedUser.pinLockedUntil).toBeInstanceOf(Date);

    // Even the correct PIN is rejected while locked.
    const duringLock = await request(app)
      .post('/api/account/payout-pin/verify')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '2468' })
      .expect(429);
    expect(duringLock.body.error.code).toBe('PIN_LOCKED');

    // After the 15-minute lock window expires, the correct PIN works and resets attempts.
    lockedUser.pinLockedUntil = new Date(Date.now() - 1_000);
    await request(app)
      .post('/api/account/payout-pin/verify')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '2468' })
      .expect(200);
    expect(lockedUser.pinFailedAttempts).toBe(0);
    expect(lockedUser.pinLockedUntil).toBeNull();
  });

  it('enforces 5-attempt OTP limit, 30s resend cooldown, expiry, and single use', async () => {
    const { db, state } = createMockDb(baseUser);
    const app = await createApp(db, env);
    const token = issueToken({ id: baseUser.id, role: baseUser.role, tokenVersion: 0 }, env);

    const req1 = await request(app)
      .post('/api/auth/pin/reset/request')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(req1.body.data).toMatchObject({ expiresInSeconds: 300, resendInSeconds: 30 });

    // Resend cooldown within 30s
    await request(app)
      .post('/api/auth/pin/reset/request')
      .set('Authorization', `Bearer ${token}`)
      .expect(429);

    // Inject known OTP hash to test attempt limits deterministically
    const knownOtp = '135790';
    const key = `pin-reset:${baseUser.phone}`;
    state.otps[0]!.codeHash = createHmac('sha256', env.JWT_SECRET).update(`pin-reset:${key}:${knownOtp}`).digest('hex');

    for (let i = 1; i <= 4; i += 1) {
      await request(app)
        .post('/api/auth/pin/reset/confirm')
        .set('Authorization', `Bearer ${token}`)
        .send({ otp: '000000', newPin: '7777' })
        .expect(400);
    }

    // 5th wrong attempt invalidates the OTP
    const locked = await request(app)
      .post('/api/auth/pin/reset/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: '000000', newPin: '7777' })
      .expect(429);
    expect(locked.body.error.code).toBe('OTP_LOCKED');
    expect(state.otps[0]!.consumedAt).toBeInstanceOf(Date);

    // Real OTP no longer works after invalidation
    await request(app)
      .post('/api/auth/pin/reset/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: knownOtp, newPin: '7777' })
      .expect(400);

    // Test expiry
    state.otps[0]!.consumedAt = null;
    state.otps[0]!.attempts = 0;
    state.otps[0]!.expiresAt = new Date(Date.now() - 1_000);
    await request(app)
      .post('/api/auth/pin/reset/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: knownOtp, newPin: '7777' })
      .expect(400);

    // Test valid confirm + single use
    state.otps[0]!.expiresAt = new Date(Date.now() + 60_000);
    const ok = await request(app)
      .post('/api/auth/pin/reset/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: knownOtp, newPin: '7777' })
      .expect(200);
    expect(ok.body.data.ok).toBe(true);
    expect(typeof ok.body.data.accessToken).toBe('string');

    // Old JWT is invalidated because tokenVersion incremented
    await request(app)
      .post('/api/auth/pin/reset/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: knownOtp, newPin: '8888' })
      .expect(401);

    // Even with new JWT, the same OTP cannot be reused
    await request(app)
      .post('/api/auth/pin/reset/confirm')
      .set('Authorization', `Bearer ${ok.body.data.accessToken}`)
      .send({ otp: knownOtp, newPin: '8888' })
      .expect(400);
  });

  it('writes AuditLog + notification, invalidates old sessions, and blocks payouts for 24h after PIN reset', async () => {
    const { db, state } = createMockDb(baseUser);
    const app = await createApp(db, env);
    const oldToken = issueToken({ id: baseUser.id, role: baseUser.role, tokenVersion: 0 }, env);

    const knownOtp = '246810';
    const key = `pin-reset:${baseUser.phone}`;
    state.otps.push({
      id: 'otp-seed',
      phone: key,
      codeHash: createHmac('sha256', env.JWT_SECRET).update(`pin-reset:${key}:${knownOtp}`).digest('hex'),
      attempts: 0,
      expiresAt: new Date(Date.now() + 300_000),
      consumedAt: null,
      createdAt: new Date(),
    });

    const reset = await request(app)
      .post('/api/auth/pin/reset/confirm')
      .set('Authorization', `Bearer ${oldToken}`)
      .send({ otp: knownOtp, newPin: '4321' })
      .expect(200);

    const newToken = reset.body.data.accessToken as string;
    expect(state.audits.some(a => a.action === 'RESET_PAYOUT_PIN')).toBe(true);
    expect(state.notifications.some(n => n.userId === baseUser.id && n.category === 'alert')).toBe(true);

    // Old token rejected, new token accepted
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`).expect(401);
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${newToken}`).expect(200);

    // Payout blocked for 24 hours
    const blocked = await request(app)
      .post('/api/referrals/payouts')
      .set('Authorization', `Bearer ${newToken}`)
      .send({ amountTzs: 5000, paymentNetwork: 'M-Pesa', paymentPhone: '+255712345678' })
      .expect(403);
    expect(blocked.body.error.code).toBe('PAYOUT_BLOCKED_AFTER_PIN_RESET');

    // Once 24h hold elapses, payout succeeds
    state.users.get(baseUser.id)!.payoutBlockedUntil = new Date(Date.now() - 1_000);
    await request(app)
      .post('/api/referrals/payouts')
      .set('Authorization', `Bearer ${newToken}`)
      .send({ amountTzs: 5000, paymentNetwork: 'M-Pesa', paymentPhone: '+255712345678' })
      .expect(201);
  });

  it('refuses to log or issue WhatsApp OTP in production without Cloud API credentials', async () => {
    const prodEnv = parseEnv({
      DATABASE_URL: 'postgresql://oda:test@localhost:5432/oda',
      NODE_ENV: 'production',
      JWT_SECRET,
      PIN_PEPPER,
      LOG_LEVEL: 'info',
    });
    const logger = pino({ level: 'silent' });
    const warnSpy = vi.spyOn(logger, 'warn');

    await expect(sendWhatsAppCode({ phone: '+255712345678', code: '654321' }, prodEnv, logger))
      .rejects.toMatchObject({ status: 503, code: 'OTP_PROVIDER_NOT_CONFIGURED' });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('rejects base64 data URLs on PATCH /api/account/profile and requires URL-based avatars', async () => {
    const { db } = createMockDb(baseUser);
    const app = await createApp(db, env);
    const token = issueToken({ id: baseUser.id, role: baseUser.role, tokenVersion: 0 }, env);

    await request(app)
      .patch('/api/account/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' })
      .expect(400);

    await request(app)
      .patch('/api/account/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarUrl: 'https://cdn.example.com/avatar.jpg' })
      .expect(200);
  });
});
