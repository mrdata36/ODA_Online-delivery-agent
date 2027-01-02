import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import type { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { issueToken } from '../src/lib/jwt.js';
import { createCloudinaryStorage, createLocalStorage } from '../src/lib/storage.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://oda:test@localhost:5432/oda',
  NODE_ENV: 'test',
  JWT_SECRET: randomBytes(32).toString('hex'),
  PIN_PEPPER: randomBytes(32).toString('hex'),
  BCRYPT_ROUNDS: '4',
  LOG_LEVEL: process.env.TEST_LOG ?? 'silent',
};

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]);
const tmpDirs: string[] = [];
afterAll(async () => { await Promise.all(tmpDirs.map((dir) => rm(dir, { recursive: true, force: true }))); });

function avatarDb() {
  const user = {
    id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 0, avatarUrl: null as string | null,
    fullName: 'Test', phone: '+255712345678', email: null, payoutPinHash: null, payoutBlockedUntil: null,
    createdAt: new Date(), updatedAt: new Date(),
  };
  const db = {
    user: {
      findUnique: async () => ({ ...user }),
      update: async ({ data }: { data: { avatarUrl: string } }) => { Object.assign(user, data); return { ...user }; },
    },
    vendor: { updateMany: async () => ({ count: 0 }) },
    $transaction: async (fn: (client: unknown) => Promise<unknown>) => fn(db),
  };
  return { db: db as unknown as PrismaClient, user };
}

describe('StorageProvider: local avatar upload', () => {
  it('stores the file on disk and persists only a URL (never base64)', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'oda-uploads-'));
    tmpDirs.push(root);
    const env = parseEnv({ ...baseEnv, STORAGE_PROVIDER: 'local' });
    const { db, user } = avatarDb();
    const app = await createApp(db, env, undefined, createLocalStorage(root));
    const token = issueToken({ id: user.id, role: 'CUSTOMER', tokenVersion: 0 }, env);

    const res = await request(app).post('/api/account/avatar')
      .set('Authorization', `Bearer ${token}`).set('Content-Type', 'image/png').send(PNG).expect(201);

    const { avatarUrl } = res.body.data as { avatarUrl: string };
    expect(avatarUrl).toMatch(/^\/uploads\/avatars\/user-1-[0-9a-f]{16}\.png$/);
    expect(avatarUrl.startsWith('data:')).toBe(false);
    expect(user.avatarUrl).toBe(avatarUrl);
    expect(await readFile(path.join(root, 'avatars', path.basename(avatarUrl)))).toEqual(PNG);
  });

  it('rejects files whose magic bytes are not an image and files over 2.5 MB', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'oda-uploads-'));
    tmpDirs.push(root);
    const env = parseEnv(baseEnv);
    const { db, user } = avatarDb();
    const app = await createApp(db, env, undefined, createLocalStorage(root));
    const token = issueToken({ id: user.id, role: 'CUSTOMER', tokenVersion: 0 }, env);
    await request(app).post('/api/account/avatar').set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'image/png').send(Buffer.from('not an image at all')).expect(400);
    const big = Buffer.concat([PNG, Buffer.alloc(2.6 * 1024 * 1024)]);
    await request(app).post('/api/account/avatar').set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'image/png').send(big).expect(413);
  });

  it('requires Cloudinary credentials when STORAGE_PROVIDER=cloudinary', () => {
    expect(() => parseEnv({ ...baseEnv, STORAGE_PROVIDER: 'cloudinary' })).toThrow(/CLOUDINARY_CLOUD_NAME/);
  });

  it('accepts image/jpg and application/octet-stream when magic bytes are valid', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'oda-uploads-'));
    tmpDirs.push(root);
    const env = parseEnv({ ...baseEnv, STORAGE_PROVIDER: 'local' });
    const { db, user } = avatarDb();
    const app = await createApp(db, env, undefined, createLocalStorage(root));
    const token = issueToken({ id: user.id, role: 'CUSTOMER', tokenVersion: 0 }, env);
    const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(64)]);

    const r1 = await request(app).post('/api/account/avatar')
      .set('Authorization', `Bearer ${token}`).set('Content-Type', 'image/jpg').send(JPEG).expect(201);
    expect((r1.body.data as { avatarUrl: string }).avatarUrl).toMatch(/^\/uploads\/avatars\/user-1-[0-9a-f]{16}\.jpg$/);

    const r2 = await request(app).post('/api/account/avatar')
      .set('Authorization', `Bearer ${token}`).set('Content-Type', 'application/octet-stream').send(PNG).expect(201);
    expect((r2.body.data as { avatarUrl: string }).avatarUrl).toMatch(/^\/uploads\/avatars\/user-1-[0-9a-f]{16}\.png$/);
  });

  it('uploads vendor menu images via POST /api/vendor/menu/image and returns a URL', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'oda-uploads-'));
    tmpDirs.push(root);
    const env = parseEnv({ ...baseEnv, STORAGE_PROVIDER: 'local' });
    const vendorUser = {
      id: 'vendor-u-1', role: 'VENDOR', isActive: true, tokenVersion: 0, avatarUrl: null,
      fullName: 'Mama Neema', phone: '+255712345679', email: null, payoutPinHash: null, payoutBlockedUntil: null,
      createdAt: new Date(), updatedAt: new Date(),
    };
    const db = {
      user: { findUnique: async () => ({ ...vendorUser }) },
    } as unknown as PrismaClient;
    const app = await createApp(db, env, undefined, createLocalStorage(root));
    const token = issueToken({ id: vendorUser.id, role: 'VENDOR', tokenVersion: 0 }, env);

    const res = await request(app).post('/api/vendor/menu/image')
      .set('Authorization', `Bearer ${token}`).set('Content-Type', 'image/png').send(PNG).expect(201);
    const { imageUrl } = res.body.data as { imageUrl: string };
    expect(imageUrl).toMatch(/^\/uploads\/menu\/vendor-u-1-[0-9a-f]{16}\.png$/);
    expect(imageUrl.startsWith('data:')).toBe(false);
    expect(await readFile(path.join(root, 'menu', path.basename(imageUrl)))).toEqual(PNG);
  });

  it('trims Cloudinary credentials, returns secure_url, and logs sanitized errors without leaking apiSecret', async () => {
    const secret = 'cloudinary-super-secret-xyz';
    const logger = {
      error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn(), trace: vi.fn(), fatal: vi.fn(),
    } as unknown as Logger;

    const okFetch = vi.fn<typeof fetch>(async () => new Response(
      JSON.stringify({ secure_url: 'https://res.cloudinary.com/oda-cloud/image/upload/v1/oda/avatars/test.png' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ));
    const storage = createCloudinaryStorage(
      { cloudName: ' "oda-cloud" ', apiKey: ' "key-123" ', apiSecret: ` "${secret}" ` },
      okFetch,
      logger,
    );
    const url = await storage.upload({ buffer: PNG, ext: '.png', folder: 'avatars', prefix: 'user-1' });
    expect(url).toBe('https://res.cloudinary.com/oda-cloud/image/upload/v1/oda/avatars/test.png');
    expect(okFetch.mock.calls[0]?.[0]).toBe('https://api.cloudinary.com/v1_1/oda-cloud/image/upload');
    const sentForm = okFetch.mock.calls[0]?.[1]?.body as FormData;
    expect(sentForm.get('api_key')).toBe('key-123');
    const expectedSig = (await import('node:crypto'))
      .createHash('sha1')
      .update(`folder=${sentForm.get('folder')}&public_id=${sentForm.get('public_id')}&timestamp=${sentForm.get('timestamp')}${secret}`)
      .digest('hex');
    expect(sentForm.get('signature')).toBe(expectedSig);

    const errFetch = vi.fn<typeof fetch>(async () => new Response(
      JSON.stringify({ error: { message: 'Invalid Signature' } }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    ));
    const errStorage = createCloudinaryStorage(
      { cloudName: 'oda-cloud', apiKey: 'key-123', apiSecret: secret },
      errFetch,
      logger,
    );
    await expect(
      errStorage.upload({ buffer: PNG, ext: '.png', folder: 'avatars', prefix: 'user-1' }),
    ).rejects.toMatchObject({ status: 502, code: 'STORAGE_UPLOAD_FAILED' });
    expect(logger.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(vi.mocked(logger.error).mock.calls);
    expect(logged).toContain('Invalid Signature');
    expect(logged).not.toContain(secret);
    expect(logged).not.toContain('key-123');
  });
});

describe('TRUST_PROXY and rate limiting', () => {
  // The /otp/request limiter (10 per 15 min) runs before body validation, so empty bodies are enough.
  const hit = (app: Parameters<typeof request>[0], ip: string) =>
    request(app).post('/api/auth/otp/request').set('X-Forwarded-For', ip).send({});

  it('keys the limiter on the forwarded client IP when TRUST_PROXY=1', async () => {
    const app = await createApp({} as PrismaClient, parseEnv({ ...baseEnv, TRUST_PROXY: '1' }));
    for (let i = 0; i < 10; i += 1) expect((await hit(app, '203.0.113.10')).status).toBe(400);
    expect((await hit(app, '203.0.113.10')).status).toBe(429);
    // A different forwarded client IP has its own bucket.
    expect((await hit(app, '203.0.113.11')).status).toBe(400);
  });

  it('ignores X-Forwarded-For when TRUST_PROXY=0 (all clients share the socket IP)', async () => {
    const app = await createApp({} as PrismaClient, parseEnv({ ...baseEnv, TRUST_PROXY: '0' }));
    for (let i = 0; i < 10; i += 1) expect((await hit(app, '198.51.100.1')).status).toBe(400);
    expect((await hit(app, '198.51.100.2')).status).toBe(429);
  });
});

describe('create-super-admin password policy', () => {
  it('refuses weak and common dev passwords', async () => {
    const { validateSuperAdminPassword } = await import('../scripts/create-super-admin.js');
    expect(validateSuperAdminPassword('short1')).toMatch(/12 characters/);
    expect(validateSuperAdminPassword('mrdata@3626')).toBeTruthy();
    expect(validateSuperAdminPassword('password12345')).toMatch(/common/);
    expect(validateSuperAdminPassword('onlylettersnodigits')).toMatch(/digit/);
    expect(validateSuperAdminPassword('Tz9-kiwi-harbor-42x')).toBeNull();
  });
});

describe('seed production guard', () => {
  it('refuses to seed when NODE_ENV=production', async () => {
    const { seed } = await import('../prisma/seed.js');
    await expect(seed({} as PrismaClient, { NODE_ENV: 'production', SEED_DEFAULT_PASSWORD: 'Abcdef123' }))
      .rejects.toThrow(/Refusing to seed a production environment/);
  });
});
