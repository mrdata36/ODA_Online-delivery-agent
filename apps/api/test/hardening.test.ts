import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { issueToken } from '../src/lib/jwt.js';
import { createLocalStorage } from '../src/lib/storage.js';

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
