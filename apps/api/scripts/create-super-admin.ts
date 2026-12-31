/**
 * Production-safe SUPER_ADMIN bootstrap.
 *
 *   SUPER_ADMIN_PHONE=+2557XXXXXXXX SUPER_ADMIN_EMAIL=you@example.com SUPER_ADMIN_PASSWORD='...' \
 *     pnpm --filter @oda/api admin:create
 *
 * Any value not supplied via env is requested interactively (password input is not echoed).
 * Uses DATABASE_URL from the environment / root .env. Never run it against a database you
 * did not intend to change; it creates (or promotes) exactly one user.
 */
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { normalizePhone } from '@oda/shared';
import { loadRootEnv } from '../src/config/env.js';
import { hashPassword } from '../src/lib/password.js';
import { createPrisma } from '../src/lib/prisma.js';

const COMMON_PASSWORDS = new Set([
  'password1234', 'password12345', 'password123456', 'passw0rd1234', 'admin1234567', 'administrator1',
  '123456789012', '1234567890ab', 'qwerty123456', 'qwertyuiop12', 'letmein12345', 'welcome12345',
  'changeme1234', 'changeme12345', 'oda123456789', 'odaadmin1234', 'mrdata@3626',
]);

export function validateSuperAdminPassword(password: string): string | null {
  if (password.length < 12) return 'Password must be at least 12 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'Password must not exceed 72 UTF-8 bytes.';
  if (!/\p{L}/u.test(password) || !/[0-9]/.test(password)) return 'Password must contain a letter and a digit.';
  const lowered = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lowered) || /^(.)\1+$/.test(password)) return 'Password is too common; choose another.';
  if (/(password|qwerty|123456|admin|letmein|changeme|mrdata)/i.test(password) && password.length < 16) {
    return 'Password contains a common dev pattern; use a longer random passphrase (16+ chars).';
  }
  return null;
}

function ask(question: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    if (hidden) {
      (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
        if (s.includes(question)) process.stdout.write(s); else process.stdout.write('*');
      };
    }
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer.trim()); });
  });
}

async function main() {
  loadRootEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set.');
  const rawPhone = process.env.SUPER_ADMIN_PHONE || await ask('Phone (+255...): ');
  const email = (process.env.SUPER_ADMIN_EMAIL || await ask('Email: ')).toLowerCase();
  const fullName = process.env.SUPER_ADMIN_NAME || 'ODA Super Admin';
  const password = process.env.SUPER_ADMIN_PASSWORD || await ask('Password (min 12 chars): ', true);

  let phone: string;
  try {
    phone = normalizePhone(rawPhone);
  } catch {
    throw new Error('Invalid phone number. Use a Tanzanian number such as +2557XXXXXXXX.');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Invalid email address.');
  const weak = validateSuperAdminPassword(password);
  if (weak) throw new Error(weak);

  const rounds = Number(process.env.BCRYPT_ROUNDS ?? '12');
  const passwordHash = await hashPassword(password, Number.isInteger(rounds) && rounds >= 10 && rounds <= 15 ? rounds : 12);
  const db = createPrisma(databaseUrl);
  try {
    const user = await db.user.upsert({
      where: { phone },
      create: { fullName, phone, email, passwordHash, role: 'SUPER_ADMIN', isActive: true },
      update: { email, passwordHash, role: 'SUPER_ADMIN', isActive: true, tokenVersion: { increment: 1 } },
      select: { id: true, phone: true, email: true, role: true },
    });
    console.log(`SUPER_ADMIN ready: ${user.phone} <${user.email}> (id ${user.id})`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(`create-super-admin: ${error instanceof Error ? error.message : 'failed'}`);
    process.exitCode = 1;
  });
}
