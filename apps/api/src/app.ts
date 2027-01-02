import { randomUUID } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pino, type Logger } from 'pino';
import type { PrismaClient } from '@prisma/client';
import type { Env } from './config/env.js';
import { HttpError } from './lib/http.js';
import { createStorage, UPLOAD_ROOT, type StorageProvider } from './lib/storage.js';
import { createDummyHash } from './lib/password.js';
import { handleErrors, notFound } from './middleware/errors.js';
import { createAuthService } from './modules/auth/service.js';
import { accountRoutes } from './modules/account/routes.js';
import { adminAlertRoutes } from './modules/admin/alerts.js';
import { adminPlatformRoutes } from './modules/admin/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { deliveryRoutes } from './modules/delivery/routes.js';
import { eventRoutes } from './modules/events/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { adminOrderRoutes, orderRoutes } from './modules/orders/routes.js';
import { publicRoutes } from './modules/public/routes.js';
import { adminReferralRoutes, referralRoutes } from './modules/referrals/routes.js';
import { vendorRoutes } from './modules/vendor/routes.js';

export function createLogger(env: Env): Logger {
  return pino({
    level: env.LOG_LEVEL,
    redact: {
      paths: ['req.headers.authorization', 'headers.authorization', '*.password', '*.passwordHash', '*.token',
        '*.accessToken', 'password', 'passwordHash', 'token', 'accessToken', 'req.body', 'res.body'],
      remove: true,
    },
  });
}

export async function createApp(db: PrismaClient, env: Env, logger = createLogger(env), storage: StorageProvider = createStorage(env, logger)) {
  const app = express();
  const dummyHash = await createDummyHash(env.BCRYPT_ROUNDS);
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use((req, res, next) => {
    const requestId = randomUUID();
    const started = process.hrtime.bigint();
    res.setHeader('X-Request-Id', requestId);
    res.once('finish', () => {
      logger.info({
        requestId, method: req.method, statusCode: res.statusCode,
        durationMs: Number(process.hrtime.bigint() - started) / 1e6,
      }, 'HTTP request completed');
    });
    next();
  });
  app.use(helmet());
  const CAPACITOR_ORIGINS = ['https://localhost', 'http://localhost', 'capacitor://localhost'];
  const allow = new Set([...env.CORS_ORIGINS, ...(env.ALLOW_CAPACITOR_ORIGINS ? CAPACITOR_ORIGINS : [])]);
  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allow.has(origin)) return callback(null, Boolean(origin));
      callback(new HttpError(403, 'ORIGIN_NOT_ALLOWED', 'Huna ruhusa ya kufanya kitendo hiki.'));
    },
    exposedHeaders: ['Date', 'X-Request-Id'],
  }));
  if (storage.name === 'local') {
    for (const folder of ['avatars', 'menu']) {
      app.use(`/uploads/${folder}`, (_req, res, next) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        next();
      }, express.static(path.join(UPLOAD_ROOT, folder), { fallthrough: true, index: false }));
    }
  }
  app.use('/api/health', healthRoutes(db));
  app.use('/api/public', publicRoutes(db, env));
  app.use('/api/events', eventRoutes(db, env));
  app.use('/api/account', accountRoutes(db, env, storage));
  app.use('/api/auth', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  }, authRoutes(db, env, createAuthService(db, env, dummyHash, logger)));
  app.use('/api/referrals', referralRoutes(db, env));
  app.use('/api/admin/referrals', adminReferralRoutes(db, env));
  app.use('/api/orders', orderRoutes(db, env));
  app.use('/api/admin/orders', adminOrderRoutes(db, env));
  app.use('/api/admin/alerts', adminAlertRoutes(db, env));
  app.use('/api/admin', adminPlatformRoutes(db, env));
  app.use('/api/vendor', vendorRoutes(db, env, storage));
  app.use('/api/delivery', deliveryRoutes(db, env));
  app.use(notFound, handleErrors(logger));
  return app;
}
