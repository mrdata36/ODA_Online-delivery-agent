import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';

export function hashPassword(password: string, cost: number): Promise<string> {
  return bcrypt.hash(password, cost);
}

export function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function createDummyHash(cost: number): Promise<string> {
  return hashPassword(randomBytes(32).toString('base64url'), cost);
}
