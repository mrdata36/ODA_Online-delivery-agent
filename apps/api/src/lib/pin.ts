import { createHmac } from 'node:crypto';
import type { Env } from '../config/env.js';
import { comparePassword, hashPassword } from './password.js';

export const PIN_MAX_FAILED_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 15 * 60_000;

/**
 * Applies a server-side HMAC-SHA256 pepper to a 4-digit PIN before bcrypt hashing.
 * Because a 4-digit PIN only has 10,000 possibilities, peppering prevents offline
 * brute-forcing if the database is leaked without the server environment secrets.
 */
export function pepperPin(pin: string, env: Pick<Env, 'PIN_PEPPER' | 'JWT_SECRET'>): string {
  const key = env.PIN_PEPPER ?? env.JWT_SECRET;
  return createHmac('sha256', key).update(`oda-pin:${pin}`).digest('hex');
}

export function hashPin(pin: string, env: Pick<Env, 'PIN_PEPPER' | 'JWT_SECRET' | 'BCRYPT_ROUNDS'>): Promise<string> {
  return hashPassword(pepperPin(pin, env), env.BCRYPT_ROUNDS);
}

export function comparePin(pin: string, hash: string, env: Pick<Env, 'PIN_PEPPER' | 'JWT_SECRET'>): Promise<boolean> {
  return comparePassword(pepperPin(pin, env), hash);
}

export function formatLockMessage(lockedUntil: Date, nowMs = Date.now()): string {
  const remainingMinutes = Math.max(1, Math.ceil((lockedUntil.getTime() - nowMs) / 60_000));
  return `PIN imefungwa kwa muda kutokana na majaribio mengi yasiyo sahihi. Jaribu tena baada ya dakika ${remainingMinutes}.`;
}
