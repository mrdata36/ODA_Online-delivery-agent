import { randomBytes } from 'node:crypto';
import express from 'express';
import type { Logger } from 'pino';
import { Prisma, type PrismaClient } from '@prisma/client';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { issueToken } from '../src/lib/jwt.js';
import { sendWhatsAppCode } from '../src/lib/whatsapp.js';
import { handleErrors, notFound } from '../src/middleware/errors.js';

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
});
