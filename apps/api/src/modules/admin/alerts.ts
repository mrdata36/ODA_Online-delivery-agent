import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { Env } from '../../config/env.js';
import { asyncHandler, send } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export function adminAlertRoutes(db: PrismaClient, env: Env) {
  const router = Router();
  router.use(requireAuth(db, env), requireRole('ADMIN', 'SUPER_ADMIN'));

  router.get('/', asyncHandler(async (_req, res) => {
    const now = Date.now();
    const fiveMinAgo = new Date(now - 5 * 60_000);
    const fortyFiveMinAgo = new Date(now - 45 * 60_000);

    const [delayedPending, delayedReady, delayedTransit, leakageAlerts] = await Promise.all([
      db.order.findMany({
        where: { status: 'PENDING', createdAt: { lte: fiveMinAgo } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, orderRef: true, status: true, createdAt: true, vendor: { select: { name: true } } },
      }),
      db.order.findMany({
        where: { status: 'READY', deliveryAgentId: null, updatedAt: { lte: fiveMinAgo } },
        orderBy: { updatedAt: 'asc' },
        select: { id: true, orderRef: true, status: true, updatedAt: true, vendor: { select: { name: true } } },
      }),
      db.order.findMany({
        where: {
          status: { in: ['ACCEPTED', 'PREPARING', 'READY', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
          createdAt: { lte: fortyFiveMinAgo },
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, orderRef: true, status: true, createdAt: true, vendor: { select: { name: true } } },
      }),
      db.leakageAlert.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    send(res, {
      delayedPending: delayedPending.map(o => ({ ...o, createdAt: o.createdAt.toISOString(), minutesOld: Math.floor((now - o.createdAt.getTime()) / 60_000) })),
      delayedReady: delayedReady.map(o => ({ ...o, updatedAt: o.updatedAt.toISOString(), minutesOld: Math.floor((now - o.updatedAt.getTime()) / 60_000) })),
      delayedTransit: delayedTransit.map(o => ({ ...o, createdAt: o.createdAt.toISOString(), minutesOld: Math.floor((now - o.createdAt.getTime()) / 60_000) })),
      leakageAlerts: leakageAlerts.map(a => ({ ...a, createdAt: a.createdAt.toISOString() })),
    });
  }));

  return router;
}
