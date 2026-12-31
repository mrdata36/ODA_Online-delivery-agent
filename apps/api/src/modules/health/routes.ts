import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { HealthResponse } from '@oda/shared';
import { asyncHandler, HttpError, send } from '../../lib/http.js';

export function healthRoutes(db: PrismaClient) {
  const router = Router();
  router.get('/', asyncHandler(async (_req, res) => {
    const metadata = { uptime: process.uptime(), timestamp: new Date().toISOString() };
    try {
      await db.$queryRaw`SELECT 1`;
    } catch {
      const health: HealthResponse = { status: 'unavailable', db: 'down', ...metadata };
      throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'Huduma haipatikani kwa sasa. Tafadhali jaribu tena baadaye.', [health]);
    }
    send<HealthResponse>(res, { status: 'ok', db: 'up', ...metadata });
  }));
  return router;
}
