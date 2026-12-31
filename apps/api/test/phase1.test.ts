import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import express, { type Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as shared from '@oda/shared';
import type { PrismaClient } from '@prisma/client';
import { createApp, createLogger } from '../src/app.js';
import { loadRootEnv, parseEnv, type Env } from '../src/config/env.js';
import { createPrisma } from '../src/lib/prisma.js';
import { issueToken } from '../src/lib/jwt.js';
import { generateOrderRef } from '../src/lib/orderRef.js';
import { requireAuth, requireRole } from '../src/middleware/auth.js';
import { handleErrors } from '../src/middleware/errors.js';
import { assertReferralAgent } from '../src/modules/auth/referral.js';
import { seed } from '../prisma/seed.js';

const password = `P9${randomBytes(12).toString('hex')}`;
const seedEnv = { NODE_ENV: 'test', SEED_DEFAULT_PASSWORD: password, BCRYPT_ROUNDS: '4' };
const schema = `oda_test_${randomBytes(10).toString('hex')}`;
let db: PrismaClient;
let env: Env;
let app: Express;
let phoneSuffix = 0;

function signup(overrides: Record<string, string> = {}) {
  const suffix = (++phoneSuffix).toString().padStart(6, '0');
  return { fullName: 'Test Customer', phone: `+255789${suffix}`, email: `test-${suffix}@oda.example`, password, ...overrides };
}

const seededUser = (role: shared.Role) => db.user.findFirstOrThrow({
  where: { role }, select: { id: true, phone: true, email: true, role: true },
});

beforeAll(async () => {
  loadRootEnv();
  const source = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!source) throw new Error('Set TEST_DATABASE_URL or DATABASE_URL to a local PostgreSQL database');
  const url = new URL(source);
  url.searchParams.set('schema', schema);
  const testUrl = url.toString();
  env = parseEnv({
    ...seedEnv, DATABASE_URL: testUrl, JWT_SECRET: randomBytes(40).toString('hex'),
    LOG_LEVEL: 'silent', CORS_ORIGINS: 'http://localhost:5173',
  });
  db = createPrisma(testUrl);
  const migration = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: testUrl, NODE_ENV: 'test' }, stdio: 'pipe', timeout: 25_000,
  });
  if (migration.status !== 0) {
    const errorCode = /Error: (P\d{4})/.exec(migration.stderr?.toString() ?? '')?.[1];
    throw new Error(`Could not migrate the isolated PostgreSQL schema${errorCode ? ` (${errorCode})` : ''}`);
  }
  await seed(db, seedEnv);
}, 35_000);

afterAll(async () => {
  if (!db) return;
  try {
    // The identifier is entirely generated above; never interpolate an external schema name.
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

beforeEach(async () => {
  app = await createApp(db, env);
});

describe('health and HTTP security', () => {
  it('reports a healthy PostgreSQL connection', async () => {
    const response = await request(app).get('/api/health').expect(200);
    expect(response.body).toMatchObject({ success: true, data: { db: 'up', status: 'ok' } });
    expect(response.headers['x-request-id']).toBeTypeOf('string');
  });

  it('returns 503 and a down snapshot when the database query fails', async () => {
    const offline = { $queryRaw: async () => { throw new Error('unavailable'); } } as unknown as PrismaClient;
    const app = await createApp(offline, env);
    const { body } = await request(app).get('/api/health').expect(503);
    expect(body).toMatchObject({ success: false, error: { details: [{ db: 'down' }] } });
  });

  it('enforces allowlisted CORS and returns structured 404 and JSON errors', async () => {
    const allowed = await request(app).get('/api/health').set('Origin', 'http://localhost:5173').expect(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    await request(app).get('/api/health').set('Origin', 'https://other.example').expect(403);
    const missing = await request(app).get('/not-a-route').expect(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    const malformed = await request(app).post('/api/auth/register').type('json').send('{').expect(400);
    expect(malformed.body.error.code).toBe('INVALID_JSON');
  });

  it('limits login attempts per client', async () => {
    const agent = request(app);
    for (let i = 0; i < 20; i += 1) await agent.post('/api/auth/login').send({}).expect(400);
    const blocked = await agent.post('/api/auth/login').send({}).expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('registration', () => {
  it('creates a normalized CUSTOMER and never serializes password data', async () => {
    const input = signup({ phone: '0793 123-456', email: ' EXAMPLE@oda.example ' });
    const { body, headers } = await request(app).post('/api/auth/register').send(input).expect(201);
    expect(body.data.user).toMatchObject({ role: 'CUSTOMER', phone: '+255793123456', email: 'example@oda.example' });
    expect('passwordHash' in body.data.user).toBe(false);
    expect(typeof body.data.accessToken === 'string').toBe(true);
    expect(headers['cache-control']).toBe('no-store');
  });

  it('rejects duplicate normalized phone or email', async () => {
    const input = signup();
    await request(app).post('/api/auth/register').send(input).expect(201);
    const byPhone = await request(app).post('/api/auth/register')
      .send(signup({ phone: `0${input.phone.slice(4)}` })).expect(409);
    const byEmail = await request(app).post('/api/auth/register')
      .send(signup({ email: input.email.toUpperCase() })).expect(409);
    expect(byPhone.body).toEqual(byEmail.body);
  });

  it('rejects weak passwords and any role supplied by the caller', async () => {
    const input = signup();
    const weak = await request(app).post('/api/auth/register').send({ ...input, password: 'weak' }).expect(400);
    expect(weak.body.error.details[0].field).toBe('password');
    await request(app).post('/api/auth/register').send({ ...input, role: 'SUPER_ADMIN' }).expect(400);
    expect(await db.user.count({ where: { phone: input.phone } })).toBe(0);
  });

  it('records exactly one attribution for a trimmed, case-insensitive code', async () => {
    const input = signup({ referralCode: '  aSha25  ' });
    const { body } = await request(app).post('/api/auth/register').send(input).expect(201);
    const profile = await db.referralProfile.findUniqueOrThrow({ where: { code: 'ASHA25' } });
    const referredUserId: string = body.data.user.id;
    expect(await db.referralAttribution.count({ where: { referredUserId, referralProfileId: profile.id } })).toBe(1);
    await request(app).post('/api/auth/register').send(input).expect(409);
    await expect(db.referralAttribution.create({
      data: { referredUserId, referralProfileId: profile.id },
    })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects invalid, unapproved, and inactive-owner codes without creating users', async () => {
    const owner = await seededUser('REFERRAL_AGENT');
    const attempt = async (referralCode: string) => {
      const input = signup({ referralCode });
      const { body } = await request(app).post('/api/auth/register').send(input).expect(400);
      expect(body.error.code).toBe('INVALID_REFERRAL');
      expect(await db.user.count({ where: { phone: input.phone } })).toBe(0);
    };
    await attempt('UNKNOWN');
    try {
      await db.referralProfile.update({ where: { userId: owner.id }, data: { isApproved: false } });
      await attempt('ASHA25');
      await db.referralProfile.update({ where: { userId: owner.id }, data: { isApproved: true } });
      await db.user.update({ where: { id: owner.id }, data: { isActive: false } });
      await attempt('ASHA25');
    } finally {
      await db.referralProfile.update({ where: { userId: owner.id }, data: { isApproved: true } });
      await db.user.update({ where: { id: owner.id }, data: { isActive: true } });
    }
  });

  it('blocks self-referral in the service and on direct DB writes', async () => {
    const agent = await seededUser('REFERRAL_AGENT');
    const profile = await db.referralProfile.findUniqueOrThrow({ where: { userId: agent.id } });
    const { body } = await request(app).post('/api/auth/register')
      .send(signup({ referralCode: profile.code, phone: agent.phone })).expect(400);
    expect(body.error.code).toBe('SELF_REFERRAL');
    await expect(db.referralAttribution.create({
      data: { referredUserId: agent.id, referralProfileId: profile.id },
    })).rejects.toThrow('Self-referrals are not allowed');
    const admin = await seededUser('ADMIN');
    await expect(db.referralProfile.update({
      where: { id: profile.id }, data: { userId: admin.id },
    })).rejects.toThrow('Referral profile owner cannot change');
    expect(() => assertReferralAgent(admin)).toThrow('REFERRAL_AGENT');
  });
});

describe('login and current user', () => {
  it.each(['phone', 'email'] as const)('authenticates using %s', async (field) => {
    const input = signup();
    await request(app).post('/api/auth/register').send(input).expect(201);
    const { body } = await request(app).post('/api/auth/login')
      .send({ identifier: input[field], password }).expect(200);
    expect(body.data.user.email).toBe(input.email);
    expect(typeof body.data.accessToken === 'string').toBe(true);
  });

  it('does not distinguish an unknown identifier from a wrong password', async () => {
    const customer = await seededUser('CUSTOMER');
    const wrong = await request(app).post('/api/auth/login')
      .send({ identifier: customer.phone, password: 'Wrong2026' }).expect(401);
    const unknown = await request(app).post('/api/auth/login')
      .send({ identifier: 'unknown@oda.example', password: 'Wrong2026' }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('rejects missing, invalid, and expired tokens', async () => {
    const customer = await seededUser('CUSTOMER');
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/auth/me').set('Authorization', 'Bearer invalid').expect(401);
    const expired = jwt.sign({ role: customer.role }, env.JWT_SECRET, {
      algorithm: 'HS256', subject: customer.id, expiresIn: -1,
    });
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`).expect(401);
  });

  it('reads the profile fresh and rejects inactive or deleted users', async () => {
    const input = signup();
    const { body } = await request(app).post('/api/auth/register').send(input).expect(201);
    const id: string = body.data.user.id;
    const auth = `Bearer ${body.data.accessToken}`;
    await db.user.update({ where: { id }, data: { fullName: 'Updated Customer' } });
    const current = await request(app).get('/api/auth/me').set('Authorization', auth).expect(200);
    expect(current.body.data.fullName).toBe('Updated Customer');
    await db.user.update({ where: { id }, data: { isActive: false } });
    await request(app).get('/api/auth/me').set('Authorization', auth).expect(403);
    await request(app).post('/api/auth/login').send({ identifier: input.phone, password }).expect(403);
    await db.user.delete({ where: { id } });
    await request(app).get('/api/auth/me').set('Authorization', auth).expect(401);
  });
});

it('applies RBAC using the current database role and allows SUPER_ADMIN to bypass', async () => {
  const guarded = express();
  guarded.get('/admin', requireAuth(db, env), requireRole('ADMIN'), (_req, res) => { res.sendStatus(204); });
  guarded.use(handleErrors(createLogger(env)));
  await request(guarded).get('/admin').expect(401);
  for (const [role, status] of [['CUSTOMER', 403], ['ADMIN', 204], ['SUPER_ADMIN', 204]] as const) {
    const user = await seededUser(role);
    const token = issueToken({ ...user, role: role === 'CUSTOMER' ? 'ADMIN' : 'CUSTOMER' }, env);
    await request(guarded).get('/admin').set('Authorization', `Bearer ${token}`).expect(status);
  }
});

it('allocates unique increasing order refs under concurrent requests', async () => {
  expect(await generateOrderRef(db)).toBe('ODA-1001');
  const refs = await Promise.all(Array.from({ length: 24 }, () => generateOrderRef(db)));
  expect(new Set(refs).size).toBe(refs.length);
  expect(refs.map((ref) => Number(ref.slice(4))).sort((a, b) => a - b))
    .toEqual(Array.from({ length: 24 }, (_, i) => 1002 + i));
  expect(await generateOrderRef(db)).toBe('ODA-1026');
});

it('enforces the order total and positive quantity checks in PostgreSQL', async () => {
  const customer = await seededUser('CUSTOMER');
  const vendor = await db.vendor.findFirstOrThrow();
  const menuItem = await db.menuItem.findFirstOrThrow({ where: { vendorId: vendor.id } });
  const data = {
    orderRef: await generateOrderRef(db), customerId: customer.id, vendorId: vendor.id,
    zoneId: vendor.zoneId, foodSubtotalTzs: 6000, deliveryFeeTzs: 1000, totalTzs: 6000,
    paymentMethod: 'CASH_ON_DELIVERY', deliveryLandmark: 'Campus gate',
  } as const;
  await expect(db.order.create({ data })).rejects.toThrow('orders_total_matches_components');
  const order = await db.order.create({ data: { ...data, totalTzs: 7000 } });
  await expect(db.orderItem.create({
    data: { orderId: order.id, menuItemId: menuItem.id, nameSnapshot: menuItem.name, unitPriceTzs: 6000, quantity: 0 },
  })).rejects.toThrow('order_items_quantity_positive');
});

it('keeps the migrated PostgreSQL enum values in sync with the shared package', async () => {
  for (const name of ['Role', 'OrderStatus', 'PaymentMethod', 'PaymentStatus', 'CommissionStatus', 'PayoutStatus'] as const) {
    const rows = await db.$queryRaw<{ value: string }[]>`
      SELECT e.enumlabel::text AS value FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = ${schema} AND t.typname = ${name}
      ORDER BY e.enumsortorder`;
    expect(rows.map(({ value }) => value)).toEqual(shared[name].options);
  }
});

it('keeps seed counts unchanged when re-run and refuses production seeding', async () => {
  const counts = () => Promise.all([
    db.user.count(), db.deliveryAgentProfile.count(), db.campusZone.count(),
    db.vendor.count(), db.menuItem.count(), db.referralProfile.count(),
  ]);
  const before = await counts();
  await seed(db, seedEnv);
  expect(await counts()).toEqual(before);
  await seed(db, seedEnv);
  expect(await counts()).toEqual(before);
  await expect(seed(db, { ...seedEnv, NODE_ENV: 'production' })).rejects.toThrow('production');
});
