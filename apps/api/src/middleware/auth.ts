import type { RequestHandler } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { Role } from '@oda/shared';
import type { Env } from '../config/env.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { verifyTokenClaims, type AccessTokenClaims, type AuthMethod } from '../lib/jwt.js';
import { profileSelect, toProfile, type ExtendedUserProfile } from '../modules/auth/profile.js';

declare global {
  // Express exposes request augmentation through its global namespace.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: ExtendedUserProfile;
      authMethod?: AuthMethod;
    }
  }
}

const unauthorized = () => new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');

export function requireAuth(db: PrismaClient, env: Env): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') ?? '')?.[1];
    if (!token) throw unauthorized();
    let claims: AccessTokenClaims;
    try {
      claims = verifyTokenClaims(token, env);
    } catch {
      throw unauthorized();
    }
    const user = await db.user.findUnique({ where: { id: claims.sub }, select: profileSelect });
    if (!user) throw unauthorized();
    if (!user.isActive) throw new HttpError(403, 'ACCOUNT_INACTIVE', 'Akaunti yako imesimamishwa kwa sasa.');
    if ((user.tokenVersion ?? 0) !== claims.tv) throw unauthorized();
    req.user = toProfile(user);
    req.authMethod = claims.am;
    next();
  });
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (req.user.role !== 'SUPER_ADMIN' && !roles.includes(req.user.role)) {
      return next(new HttpError(403, 'FORBIDDEN', 'Huna ruhusa ya kufanya kitendo hiki.'));
    }
    next();
  };
}
