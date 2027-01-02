import { randomBytes } from 'node:crypto';
import express from 'express';
import type { Logger } from 'pino';
import { Prisma, type PrismaClient } from '@prisma/client';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { issueToken, verifyTokenClaims } from '../src/lib/jwt.js';
import { sendWhatsAppCode } from '../src/lib/whatsapp.js';
import { handleErrors, notFound } from '../src/middleware/errors.js';
import { createAuthService } from '../src/modules/auth/service.js';
import { otpVerifySchema } from '../src/modules/auth/schemas.js';

const ORIGIN = 'https://admin.oda.app';

const baseEnv = {
  DATABASE_URL: 'postgresql://oda:test@localhost:5432/oda',
  NODE_ENV: 'test',
  JWT_SECRET: randomBytes(32).toString('hex'),
  PIN_PEPPER: randomBytes(32).toString('hex'),
  CORS_ORIGINS: ORIGIN,
  BCRYPT_ROUNDS: '4',
  LOG_LEVEL: 'silent',
};

function makeSilentLogger() {
  return {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
  } as unknown as Logger;
}

describe('WhatsApp signup OTP format', () => {
  it('generates six numeric digits accepted by verification and the Meta template', async () => {
    const db = {
      otpCode: {
        findFirst: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(0),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockResolvedValue({ id: 'otp-1' }),
      },
      user: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: async (operations: Promise<unknown>[]) => Promise.all(operations),
    } as unknown as PrismaClient;
    const env = parseEnv({
      ...baseEnv,
      WHATSAPP_CLOUD_API_TOKEN: 'meta-token',
      WHATSAPP_PHONE_NUMBER_ID: '1587437924442400',
    });
    const logger = makeSilentLogger();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ messages: [{ id: 'wamid.otp' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    try {
      await createAuthService(db, env, 'dummy-password-hash', logger).requestOtp('+255712345678');
      const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as {
        template: { components: { parameters: { text: string }[] }[] };
      };
      const code = body.template.components[0]?.parameters[0]?.text;
      expect(code).toMatch(/^\d{6}$/);
      expect(otpVerifySchema.safeParse({ phone: '+255712345678', code }).success).toBe(true);
      expect(body.template.components[1]?.parameters[0]?.text).toBe(code);
      expect(otpVerifySchema.safeParse({ phone: '+255712345678', code: code?.slice(1) }).success).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('CORS Date header exposure', () => {
  it('exposes Date and X-Request-Id headers on GET and preflight OPTIONS from an allowlisted origin', async () => {
    const db = { $queryRaw: async () => [{ '?column?': 1 }] } as unknown as PrismaClient;
    const app = await createApp(db, parseEnv(baseEnv));

    const getRes = await request(app)
      .get('/api/health')
      .set('Origin', ORIGIN)
      .expect(200);
    expect(getRes.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(getRes.headers['access-control-expose-headers']).toMatch(/\bDate\b/i);
    expect(getRes.headers['access-control-expose-headers']).toMatch(/\bX-Request-Id\b/i);

    const optRes = await request(app)
      .options('/api/health')
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'GET');
    expect(optRes.status).toBeLessThan(300);
    expect(optRes.headers['access-control-allow-origin']).toBe(ORIGIN);
  });

  it('rejects disallowed origins with a calm Swahili 403 error', async () => {
    const app = await createApp({} as PrismaClient, parseEnv(baseEnv));
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example')
      .expect(403);
    expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
    expect(res.body.error.message).toBe('Huna ruhusa ya kufanya kitendo hiki.');
  });

  it('allows Capacitor native WebView origins by default and blocks them when ALLOW_CAPACITOR_ORIGINS=false', async () => {
    const db = { $queryRaw: async () => [{ '?column?': 1 }] } as unknown as PrismaClient;
    const defaultApp = await createApp(db, parseEnv(baseEnv));

    for (const nativeOrigin of ['https://localhost', 'capacitor://localhost']) {
      const res = await request(defaultApp)
        .get('/api/health')
        .set('Origin', nativeOrigin)
        .expect(200);
      expect(res.headers['access-control-allow-origin']).toBe(nativeOrigin);
    }

    const strictApp = await createApp(db, parseEnv({ ...baseEnv, ALLOW_CAPACITOR_ORIGINS: 'false' }));
    const blocked = await request(strictApp)
      .get('/api/health')
      .set('Origin', 'https://localhost')
      .expect(403);
    expect(blocked.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });
});

describe('Production-safe Swahili error responses', () => {
  it('returns calm Swahili 404, 400 validation, 401 and 403 responses without internal dumps', async () => {
    const env = parseEnv(baseEnv);
    const db = {
      user: {
        findUnique: async () => ({
          id: 'u-1',
          fullName: 'Amina',
          phone: '+255712345678',
          email: null,
          role: 'CUSTOMER',
          avatarUrl: null,
          payoutPinHash: null,
          payoutBlockedUntil: null,
          isActive: true,
          tokenVersion: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
    } as unknown as PrismaClient;
    const app = await createApp(db, env);

    const r404 = await request(app).get('/api/does-not-exist').expect(404);
    expect(r404.body.error.code).toBe('NOT_FOUND');
    expect(r404.body.error.message).toBe('Taarifa unayoitafuta haipatikani.');

    const r400 = await request(app).post('/api/auth/login').send({}).expect(400);
    expect(r400.body.error.code).toBe('VALIDATION_ERROR');
    expect(r400.body.error.message).toMatch(/Taarifa zilizotumwa si sahihi/);
    expect(JSON.stringify(r400.body)).not.toMatch(/ZodError|invalid_type|unrecognized_keys/i);

    const r401 = await request(app).get('/api/auth/me').expect(401);
    expect(r401.body.error.code).toBe('UNAUTHORIZED');
    expect(r401.body.error.message).toBe('Tafadhali ingia tena kwenye akaunti yako.');

    const customerToken = issueToken({ id: 'u-1', role: 'CUSTOMER', tokenVersion: 0 }, env);
    const r403 = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);
    expect(r403.body.error.code).toBe('FORBIDDEN');
    expect(r403.body.error.message).toBe('Huna ruhusa ya kufanya kitendo hiki.');
  });

  it('maps Prisma P2002 to 409 CONFLICT and hides raw Prisma details, codes and SQL', async () => {
    const logger = makeSilentLogger();
    const app = express();
    app.use((_req, res, next) => {
      res.setHeader('X-Request-Id', 'req-test-p2002');
      next();
    });
    app.get('/boom-p2002', () => {
      throw new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the fields: (`phone`) at postgres://user:secret@db:5432/oda',
        { code: 'P2002', clientVersion: 'test' },
      );
    });
    app.get('/boom-p2025', () => {
      throw new Prisma.PrismaClientKnownRequestError(
        'An operation failed because it depends on one or more records that were required but not found.',
        { code: 'P2025', clientVersion: 'test' },
      );
    });
    app.get('/boom-500', () => {
      throw new Error('SELECT * FROM users WHERE secret=/app/src/internal/db.ts failed at localhost:5433');
    });
    app.use(notFound, handleErrors(logger));

    const conflict = await request(app).get('/boom-p2002').expect(409);
    expect(conflict.body.error.code).toBe('CONFLICT');
    expect(conflict.body.error.message).toBe('Taarifa hii tayari imesajiliwa.');
    expect(JSON.stringify(conflict.body)).not.toMatch(/P2002|prisma|postgres:\/\/|secret|phone/i);

    const missing = await request(app).get('/boom-p2025').expect(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    expect(missing.body.error.message).toBe('Taarifa unayoitafuta haipatikani.');
    expect(JSON.stringify(missing.body)).not.toMatch(/P2025|prisma/i);

    const internal = await request(app).get('/boom-500').expect(500);
    expect(internal.body.error.code).toBe('INTERNAL_ERROR');
    expect(internal.body.error.message).toBe('Kumetokea hitilafu ya kiufundi. Tafadhali jaribu tena baadaye.');
    expect(internal.body.error.details).toEqual([{ requestId: 'req-test-p2002' }]);
    expect(JSON.stringify(internal.body)).not.toMatch(/SELECT|users|\/app\/src|localhost|5433|stack/i);
    expect(logger.error).toHaveBeenCalledTimes(3);
  });
});

describe('Health endpoint safety', () => {
  it('returns status ok and db up without leaking DATABASE_URL', async () => {
    const db = { $queryRaw: async () => [{ '?column?': 1 }] } as unknown as PrismaClient;
    const app = await createApp(db, parseEnv(baseEnv));
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body.data).toMatchObject({ status: 'ok', db: 'up' });
    expect(JSON.stringify(res.body)).not.toMatch(/DATABASE_URL|postgresql:\/\/|test@localhost/i);
  });

  it('returns 503 with db down and never leaks database connection errors or credentials', async () => {
    const db = {
      $queryRaw: async () => {
        throw new Error('Can not reach postgres://oda:super-secret@db.internal:5432/oda');
      },
    } as unknown as PrismaClient;
    const app = await createApp(db, parseEnv(baseEnv));
    const res = await request(app).get('/api/health').expect(503);
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(res.body.error.details[0]).toMatchObject({ status: 'unavailable', db: 'down' });
    expect(JSON.stringify(res.body)).not.toMatch(/super-secret|postgres:\/\/|db\.internal|5432/i);
  });
});

describe('Production config and WhatsApp guards', () => {
  it('validates JWT_SECRET, PIN_PEPPER and Cloudinary vars in production', () => {
    const validProd = {
      DATABASE_URL: 'postgresql://oda:prod@db.example.com:5432/oda',
      NODE_ENV: 'production',
      JWT_SECRET: randomBytes(32).toString('hex'),
      PIN_PEPPER: randomBytes(32).toString('hex'),
      TRUST_PROXY: '1',
      STORAGE_PROVIDER: 'cloudinary',
      CLOUDINARY_CLOUD_NAME: 'oda-cloud',
      CLOUDINARY_API_KEY: 'key-123',
      CLOUDINARY_API_SECRET: 'secret-456',
    };
    expect(() => parseEnv(validProd)).not.toThrow();
    expect(() => parseEnv({ ...validProd, JWT_SECRET: 'too-short' })).toThrow(/JWT_SECRET/);
    expect(() => parseEnv({ ...validProd, PIN_PEPPER: undefined })).toThrow(/PIN_PEPPER/);
    expect(() => parseEnv({ ...validProd, PIN_PEPPER: 'short-pepper' })).toThrow(/PIN_PEPPER/);
    expect(() => parseEnv({ ...validProd, CLOUDINARY_API_SECRET: undefined })).toThrow(/CLOUDINARY_API_SECRET/);
  });

  it('fails closed in production when WhatsApp credentials are missing and never logs [DEV WHATSAPP OTP]', async () => {
    const prodEnv = parseEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      PIN_PEPPER: randomBytes(32).toString('hex'),
      WHATSAPP_CLOUD_API_TOKEN: undefined,
      WHATSAPP_PHONE_NUMBER_ID: undefined,
    });
    const logger = makeSilentLogger();
    await expect(
      sendWhatsAppCode({ phone: '+255712345678', code: '4821' }, prodEnv, logger),
    ).rejects.toMatchObject({ status: 503, code: 'OTP_PROVIDER_NOT_CONFIGURED' });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('sends OTP codes using the oda_otp en template with body and url button parameters', async () => {
    const waToken = 'meta-token-secret-xyz';
    const waEnv = parseEnv({
      ...baseEnv,
      WHATSAPP_CLOUD_API_TOKEN: waToken,
      WHATSAPP_PHONE_NUMBER_ID: '1587437924442400',
    });
    const logger = makeSilentLogger();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ messages: [{ id: 'wamid.001' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    try {
      await sendWhatsAppCode({ phone: '+255707085680', code: '4821' }, waEnv, logger);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const [url, init] = fetchSpy.mock.calls[0]!;
      expect(url).toBe('https://graph.facebook.com/v21.0/1587437924442400/messages');
      expect(init?.method).toBe('POST');
      expect(init?.headers).toMatchObject({
        Authorization: `Bearer ${waToken}`,
        'Content-Type': 'application/json',
      });

      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).toEqual({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: '255707085680',
        type: 'template',
        template: {
          name: 'oda_otp',
          language: { code: 'en' },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: '4821' }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: '4821' }] },
          ],
        },
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('retries once with body-only components when Meta returns 400 parameter mismatch (132000)', async () => {
    const waEnv = parseEnv({
      ...baseEnv,
      WHATSAPP_CLOUD_API_TOKEN: 'meta-token-secret-xyz',
      WHATSAPP_PHONE_NUMBER_ID: '1587437924442400',
    });
    const logger = makeSilentLogger();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 132000,
              message: 'Number of parameters does not match the expected number of params',
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [{ id: 'wamid.123' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    try {
      await expect(sendWhatsAppCode({ phone: '+255707085680', code: '4821' }, waEnv, logger)).resolves.toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      const secondBody = JSON.parse(String(fetchSpy.mock.calls[1]![1]?.body)) as {
        template: { components: unknown[] };
      };
      expect(secondBody.template.components).toEqual([
        { type: 'body', parameters: [{ type: 'text', text: '4821' }] },
      ]);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('throws 502 OTP_DELIVERY_FAILED and logs sanitized Meta metadata without leaking OTP or token', async () => {
    const waToken = 'super-secret-meta-token-999';
    const otpCode = '7394';
    const waEnv = parseEnv({
      ...baseEnv,
      WHATSAPP_CLOUD_API_TOKEN: waToken,
      WHATSAPP_PHONE_NUMBER_ID: '1587437924442400',
    });
    const logger = makeSilentLogger();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 190,
            error_subcode: 463,
            message: 'Session has expired',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      await expect(sendWhatsAppCode({ phone: '+255707085680', code: otpCode }, waEnv, logger)).rejects.toMatchObject({
        status: 502,
        code: 'OTP_DELIVERY_FAILED',
      });
      expect(logger.error).toHaveBeenCalledTimes(1);
      const serializedLogs = JSON.stringify(vi.mocked(logger.error).mock.calls);
      expect(serializedLogs).toContain('"metaCode":190');
      expect(serializedLogs).not.toContain(otpCode);
      expect(serializedLogs).not.toContain(waToken);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('does not retry a generic Meta invalid-parameter error without the required authentication button', async () => {
    const waEnv = parseEnv({
      ...baseEnv,
      WHATSAPP_CLOUD_API_TOKEN: 'meta-token-secret-xyz',
      WHATSAPP_PHONE_NUMBER_ID: '1587437924442400',
    });
    const logger = makeSilentLogger();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 100,
            message: '(#100) Invalid parameter',
            error_data: { details: 'Phone 255707085680 with code 4821 has an invalid parameter' },
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      await expect(sendWhatsAppCode({ phone: '+255707085680', code: '4821' }, waEnv, logger)).rejects.toMatchObject({
        status: 502,
        code: 'OTP_DELIVERY_FAILED',
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(logger.warn).not.toHaveBeenCalled();
      const serializedLogs = JSON.stringify(vi.mocked(logger.error).mock.calls);
      expect(serializedLogs).toContain('has an invalid parameter');
      expect(serializedLogs).toContain('[redacted]');
      expect(serializedLogs).not.toContain('255707085680');
      expect(serializedLogs).not.toContain('4821');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('retries once with en_US when Meta returns template translation missing (132001) on en', async () => {
    const waEnv = parseEnv({
      ...baseEnv,
      WHATSAPP_CLOUD_API_TOKEN: 'meta-token-secret-xyz',
      WHATSAPP_PHONE_NUMBER_ID: '1587437924442400',
    });
    const logger = makeSilentLogger();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 132001,
              message: 'Template name does not exist in the translation',
            },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [{ id: 'wamid.456' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    try {
      await expect(sendWhatsAppCode({ phone: '+255707085680', code: '4821' }, waEnv, logger)).resolves.toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      const secondBody = JSON.parse(String(fetchSpy.mock.calls[1]![1]?.body)) as {
        template: { language: { code: string } };
      };
      expect(secondBody.template.language.code).toBe('en_US');
      expect(logger.warn).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('Password setup for Google and WhatsApp OTP sessions', () => {
  it('allows google/otp sessions to set a password without currentPassword and upgrades JWT to am=password', async () => {
    const env = parseEnv(baseEnv);
    const userState = {
      id: 'u-google-1',
      fullName: 'Amina',
      phone: 'google:sub-123',
      email: 'amina@example.com',
      role: 'CUSTOMER' as const,
      avatarUrl: null,
      payoutPinHash: null,
      payoutBlockedUntil: null,
      passwordHash: '$2b$04$invalidrandomhash00000000000000000000000000000000000',
      isActive: true,
      tokenVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const db = {
      user: {
        findUnique: async () => ({ ...userState }),
        update: async ({ data }: { data: { passwordHash: string; tokenVersion: { increment: number } } }) => {
          userState.passwordHash = data.passwordHash;
          userState.tokenVersion += data.tokenVersion.increment;
          return { id: userState.id, role: userState.role, tokenVersion: userState.tokenVersion };
        },
      },
    } as unknown as PrismaClient;
    const app = await createApp(db, env);

    const googleToken = issueToken({ id: userState.id, role: 'CUSTOMER', tokenVersion: 0 }, env, 'google');
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${googleToken}`)
      .expect(200);
    expect(meRes.body.data.authMethod).toBe('google');

    const setRes = await request(app)
      .post('/api/account/password')
      .set('Authorization', `Bearer ${googleToken}`)
      .send({ newPassword: 'NewPassword99' })
      .expect(200);
    expect(setRes.body.data.updated).toBe(true);
    expect(setRes.body.data.authMethod).toBe('password');
    const upgradedToken = setRes.body.data.accessToken as string;
    expect(verifyTokenClaims(upgradedToken, env)).toMatchObject({ sub: userState.id, tv: 1, am: 'password' });

    // Now that the session is password-authenticated, omitting currentPassword must fail.
    const denyRes = await request(app)
      .post('/api/account/password')
      .set('Authorization', `Bearer ${upgradedToken}`)
      .send({ newPassword: 'AnotherPassword88' })
      .expect(400);
    expect(denyRes.body.error.code).toBe('CURRENT_PASSWORD_REQUIRED');
  });
});

describe('Admin CRUD, Announcements, and Management Role Requests', () => {
  it('allows public role request creation (inactive pending Admin approval) and notifies via ticket', async () => {
    const env = parseEnv(baseEnv);
    const createdTickets: Record<string, unknown>[] = [];
    let createdUser: Record<string, unknown> | null = null;
    const tx = {
      user: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          createdUser = { id: 'u-req-1', ...data };
          return createdUser;
        },
      },
      campusZone: {
        findFirst: async () => ({ id: 'z-1', name: 'ATC', deliveryFeeTzs: 1500, isActive: true }),
      },
      vendor: { create: async () => ({ id: 'v-1' }) },
      deliveryAgentProfile: { create: async () => ({ id: 'd-1' }) },
      referralProfile: { create: async () => ({ id: 'r-1' }) },
      supportTicket: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          createdTickets.push(data);
          return { id: 't-1', ...data };
        },
      },
    };
    const db = {
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      campusZone: { findMany: async () => [{ id: 'z-1', name: 'ATC', deliveryFeeTzs: 1500 }] },
    } as unknown as PrismaClient;
    const app = await createApp(db, env);

    const zRes = await request(app).get('/api/public/zones').expect(200);
    expect(zRes.body.data).toHaveLength(1);

    const res = await request(app)
      .post('/api/public/role-requests')
      .send({
        fullName: 'Asha Vendor',
        phone: '+255712345678',
        password: 'StrongPassword1',
        requestedRole: 'VENDOR',
        restaurantName: 'Asha Kitchen',
        zoneId: 'z-1',
      })
      .expect(201);
    expect(res.body.data.status).toBe('PENDING_APPROVAL');
    expect(createdUser).toMatchObject({ role: 'VENDOR', isActive: false });
    expect(createdTickets[0]).toMatchObject({ category: 'ROLE_REQUEST', status: 'OPEN' });
  });

  it('grants ADMIN CRUD for users/announcements/zones while protecting SUPER_ADMIN accounts', async () => {
    const env = parseEnv(baseEnv);
    const adminUser = {
      id: 'adm-1', fullName: 'Admin One', phone: '+255700000010', email: 'a@oda.tz',
      role: 'ADMIN' as const, avatarUrl: null, payoutPinHash: null, payoutBlockedUntil: null,
      isActive: true, tokenVersion: 0, createdAt: new Date(), updatedAt: new Date(),
    };
    const superTarget = {
      id: 'sup-1', fullName: 'Super One', phone: '+255700000001', email: 's@oda.tz',
      role: 'SUPER_ADMIN' as const, isActive: true,
    };
    const now = new Date();
    const tx = {
      user: {
        create: async ({ data }: { data: Record<string, unknown> }) => ({ id: 'u-new', ...data, createdAt: now }),
        update: async ({ data }: { data: Record<string, unknown> }) => ({ id: 'u-new', ...data }),
      },
      vendor: {
        findFirst: async () => null,
        create: async () => ({}),
        count: async () => 0,
      },
      order: { count: async () => 0 },
      deliveryAgentProfile: { upsert: async () => ({}) },
      referralProfile: { upsert: async () => ({}) },
      campusZone: { findFirst: async () => ({ id: 'z-1' }) },
    };
    const supportTickets: {
      id: string; category: string; message: string; resolutionNote: string | null;
      status: string; createdAt: Date; updatedAt: Date;
    }[] = [];
    const db = {
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      user: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          if (where.id === adminUser.id) return adminUser;
          if (where.id === superTarget.id) return superTarget;
          return { id: where.id, role: 'CUSTOMER', fullName: 'Customer', phone: '+255711111111' };
        },
        findMany: async () => [{ id: 'u-new' }],
        delete: async () => ({ id: 'u-new' }),
      },
      auditLog: { create: async () => ({ id: 'log-1' }) },
      supportTicket: {
        create: async ({ data }: { data: { category: string; message: string; resolutionNote: string; status: string } }) => {
          const row = { id: 'ann-1', ...data, createdAt: now, updatedAt: now };
          supportTickets.push(row);
          return row;
        },
        findFirst: async ({ where }: { where: { id: string } }) => supportTickets.find(r => r.id === where.id) ?? null,
        findMany: async ({ where }: { where: { category?: { startsWith?: string }; NOT?: unknown } }) =>
          where.category?.startsWith ? supportTickets : [],
        update: async ({ where, data }: { where: { id: string }; data: Partial<typeof supportTickets[0]> }) => {
          const row = supportTickets.find(r => r.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const idx = supportTickets.findIndex(r => r.id === where.id);
          if (idx >= 0) supportTickets.splice(idx, 1);
          return { id: where.id };
        },
      },
      userNotification: { createMany: async () => ({ count: 1 }) },
      vendor: { count: async ({ where }: { where: { zoneId?: string } }) => (where.zoneId === 'z-used' ? 1 : 0) },
      order: { count: async () => 0 },
      campusZone: { delete: async ({ where }: { where: { id: string } }) => ({ id: where.id, name: 'Test Zone' }) },
    } as unknown as PrismaClient;

    const app = await createApp(db, env);
    const adminToken = issueToken({ id: adminUser.id, role: 'ADMIN', tokenVersion: 0 }, env, 'password');

    // ADMIN cannot create or modify/delete SUPER_ADMIN.
    await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Hack', phone: '+255722222222', password: 'StrongPassword1', role: 'SUPER_ADMIN' })
      .expect(403);
    await request(app)
      .patch(`/api/admin/users/${superTarget.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Edited' })
      .expect(403);
    await request(app)
      .delete(`/api/admin/users/${superTarget.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    // ADMIN can CRUD regular users, announcements, and delete zones.
    await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'New Agent', phone: '+255733333333', password: 'StrongPassword1', role: 'DELIVERY_AGENT', vehicleType: 'BODA_BODA' })
      .expect(201);

    const annRes = await request(app)
      .post('/api/admin/announcements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Karibu', message: 'Ofa ya leo 10%', targetRole: 'ALL' })
      .expect(201);
    expect(annRes.body.data.recipientCount).toBe(1);

    await request(app)
      .patch('/api/admin/announcements/ann-1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Karibu Sana', status: 'ARCHIVED' })
      .expect(200);

    await request(app)
      .delete('/api/admin/announcements/ann-1')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    await request(app)
      .delete('/api/admin/zones/z-unused')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const usedZoneRes = await request(app)
      .delete('/api/admin/zones/z-used')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    expect(usedZoneRes.body.error.code).toBe('ZONE_IN_USE');
  });
});
