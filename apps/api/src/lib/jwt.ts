import jwt from 'jsonwebtoken';
import { Role } from '@oda/shared';
import type { Env } from '../config/env.js';

export type AuthMethod = 'password' | 'otp' | 'google';

export type AccessTokenClaims = {
  sub: string;
  role: Role;
  tv: number;
  am?: AuthMethod;
};

const VALID_AUTH_METHODS = new Set<string>(['password', 'otp', 'google']);

export function issueToken(
  user: { id: string; role: Role; tokenVersion?: number },
  env: Env,
  authMethod?: AuthMethod,
): string {
  const payload: { role: Role; tv: number; am?: AuthMethod } = {
    role: user.role,
    tv: user.tokenVersion ?? 0,
    ...(authMethod ? { am: authMethod } : {}),
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    algorithm: 'HS256', subject: user.id, expiresIn: env.JWT_EXPIRES_IN,
  });
}

export function verifyTokenClaims(token: string, env: Env): AccessTokenClaims {
  const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  if (typeof payload === 'string' || typeof payload.sub !== 'string' || !payload.sub
    || typeof payload.exp !== 'number' || !Role.safeParse(payload.role).success) {
    throw new Error('Invalid access token claims');
  }
  const tv = typeof payload.tv === 'number' && Number.isInteger(payload.tv) && payload.tv >= 0 ? payload.tv : 0;
  const am = typeof payload.am === 'string' && VALID_AUTH_METHODS.has(payload.am)
    ? (payload.am as AuthMethod)
    : undefined;
  return { sub: payload.sub, role: payload.role as Role, tv, ...(am ? { am } : {}) };
}

export function verifyToken(token: string, env: Env): string {
  return verifyTokenClaims(token, env).sub;
}
