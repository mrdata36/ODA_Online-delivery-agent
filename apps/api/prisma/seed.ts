import { fileURLToPath } from 'node:url';
import { passwordSchema, type Role } from '@oda/shared';
import type { PrismaClient } from '@prisma/client';
import { loadRootEnv } from '../src/config/env.js';
import { hashPassword } from '../src/lib/password.js';
import { createPrisma } from '../src/lib/prisma.js';
import { normalizePhone } from '../src/lib/phone.js';
import { assertReferralAgent } from '../src/modules/auth/referral.js';

const accounts = [
  { role: 'SUPER_ADMIN', fullName: 'ODA Dev Super Admin', phone: '+255700000001', email: 'superadmin@oda.example' },
  { role: 'ADMIN', fullName: 'ODA Dev Admin', phone: '+255700000002', email: 'admin@oda.example' },
  { role: 'VENDOR', fullName: 'Neema Mushi', phone: '+255700000003', email: 'vendor@oda.example' },
  { role: 'DELIVERY_AGENT', fullName: 'Juma Mollel', phone: '+255700000004', email: 'delivery@oda.example' },
  { role: 'REFERRAL_AGENT', fullName: 'Asha Kimaro', phone: '+255700000005', email: 'referral@oda.example' },
  { role: 'CUSTOMER', fullName: 'Rehema Joseph', phone: '+255700000006', email: 'customer@oda.example' },
  { role: 'CUSTOMER', fullName: 'Thomas M Sengerema', phone: '+255707085680', email: 'tsengerema03@gmail.com' },
] as const satisfies readonly { role: Role; fullName: string; phone: string; email: string }[];

export async function seed(db: PrismaClient, env: NodeJS.ProcessEnv) {
  if (process.env.NODE_ENV === 'production' || env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production environment');
  }
  const password = passwordSchema.safeParse(env.SEED_DEFAULT_PASSWORD);
  if (!password.success) throw new Error('Set SEED_DEFAULT_PASSWORD to a local password that meets the password policy');
  const rounds = Number(env.BCRYPT_ROUNDS ?? '12');
  if (!Number.isInteger(rounds) || rounds < 4 || rounds > 15) throw new Error('BCRYPT_ROUNDS must be an integer from 4 to 15');
  const passwordHash = await hashPassword(password.data, rounds);
  await db.$transaction(async (tx) => {
    const zones = [
      { name: 'NM-AIST area', deliveryFeeTzs: 1500 },
      { name: 'Arusha Technical College area', deliveryFeeTzs: 1000 },
      { name: 'IAA area', deliveryFeeTzs: 1750 },
      { name: 'Mount Meru University area', deliveryFeeTzs: 2000 },
    ];
    for (const zone of zones) {
      await tx.campusZone.upsert({ where: { name: zone.name }, create: zone, update: {} });
    }
    const campus = await tx.campusZone.findUniqueOrThrow({ where: { name: 'Arusha Technical College area' } });

    const users = new Map<Role, { id: string; phone: string; role: Role }>();
    for (const account of accounts) {
      const phone = normalizePhone(account.phone);
      const user = await tx.user.upsert({
        where: { phone }, update: {},
        create: { ...account, phone, passwordHash },
        select: { id: true, phone: true, role: true, email: true },
      });
      if (user.role !== account.role || user.email !== account.email) {
        throw new Error('A seed account conflicts with existing account data');
      }
      users.set(user.role, user);
    }
    const delivery = users.get('DELIVERY_AGENT');
    const agent = users.get('REFERRAL_AGENT');
    const admin = users.get('ADMIN');
    const owner = users.get('VENDOR');
    if (!delivery || !agent || !admin || !owner) throw new Error('Seed roles are incomplete');
    assertReferralAgent(agent);
    await tx.deliveryAgentProfile.upsert({
      where: { userId: delivery.id }, create: { userId: delivery.id, vehicleType: 'BODA_BODA' }, update: {},
    });
    await tx.referralProfile.upsert({
      where: { userId: agent.id },
      create: { userId: agent.id, code: 'ASHA25', isApproved: true, approvedById: admin.id },
      update: {},
    });
    const vendor = await tx.vendor.upsert({
      where: { slug: 'mama-neema-kitchen' }, update: {},
      create: {
        slug: 'mama-neema-kitchen', name: 'Mama Neema Kitchen', ownerId: owner.id,
        description: 'Arusha campus lunch plates and snacks', zoneId: campus.id, phone: owner.phone, isOpen: true,
      },
    });
    const menu = [
      { id: 'c000000000000000000000001', name: 'Wali na Kuku', priceTzs: 6000, category: 'Lunch', description: 'Rice, chicken stew, and greens' },
      { id: 'c000000000000000000000002', name: 'Chips Mayai', priceTzs: 3500, category: 'Lunch', description: 'Chips omelette with kachumbari' },
      { id: 'c000000000000000000000003', name: 'Mishkaki', priceTzs: 4500, category: 'Grill', description: 'Grilled beef skewers' },
      { id: 'c000000000000000000000004', name: 'Chai na Mandazi', priceTzs: 2000, category: 'Breakfast', description: 'Spiced milk tea and mandazi' },
    ];
    for (const item of menu) {
      await tx.menuItem.upsert({ where: { id: item.id }, update: {}, create: { ...item, vendorId: vendor.id } });
    }
  }, { timeout: 15_000 });
  return accounts.map(({ role, phone }) => ({ role, phone }));
}

async function main() {
  loadRootEnv();
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed a production environment');
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('Set DATABASE_URL before seeding');
    process.exitCode = 1;
    return;
  }
  const db = createPrisma(process.env.DATABASE_URL);
  try {
    for (const { role, phone } of await seed(db, process.env)) console.log(`${role}\t${phone}`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    const msg = error instanceof Error ? error.message : '';
    console.error(/^(Set SEED_DEFAULT_PASSWORD|BCRYPT_ROUNDS|A seed account conflicts)/.test(msg)
      ? msg : 'Seed failed. Confirm the local database is reachable and migrations were applied.');
    process.exitCode = 1;
  });
}
