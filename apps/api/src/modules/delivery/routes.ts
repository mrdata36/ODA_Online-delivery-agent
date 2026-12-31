import { json, Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { Env } from '../../config/env.js';
import { firstNameOnly, sameCode } from '../../lib/antiLeakage.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { emitOrderEvent } from '../events/routes.js';
import { awardFirstOrderCommission } from '../referrals/service.js';

const availabilitySchema = z.object({
  isAvailable: z.boolean(),
}).strict();

const deliverSchema = z.object({
  deliveryCode: z.string().regex(/^\d{4}$/, 'Delivery code lazima iwe na tarakimu 4.'),
  codConfirmed: z.boolean().optional(),
}).strict();

const issueSchema = z.object({
  orderId: z.string().optional(),
  category: z.string().trim().min(2).max(80),
  message: z.string().trim().min(2).max(400),
}).strict();

export function deliveryRoutes(db: PrismaClient, env: Env) {
  const router = Router();
  const parseJson = json({ limit: '16kb', inflate: false });

  router.use(requireAuth(db, env), requireRole('DELIVERY_AGENT'));

  async function ensureProfile(userId: string) {
    const existing = await db.deliveryAgentProfile.findUnique({ where: { userId } });
    if (existing) return existing;
    return db.deliveryAgentProfile.create({ data: { userId, vehicleType: 'BODA_BODA', isAvailable: false } });
  }

  router.get('/status', asyncHandler(async (req, res) => {
    const profile = await ensureProfile(req.user!.id);
    send(res, { isAvailable: profile.isAvailable, vehicleType: profile.vehicleType });
  }));

  router.patch('/availability', parseJson, validate(availabilitySchema), asyncHandler(async (req, res) => {
    const { isAvailable } = res.locals.validated as z.infer<typeof availabilitySchema>;
    await ensureProfile(req.user!.id);
    const updated = await db.deliveryAgentProfile.update({
      where: { userId: req.user!.id },
      data: { isAvailable },
    });
    send(res, { isAvailable: updated.isAvailable, vehicleType: updated.vehicleType });
  }));

  router.get('/orders/available', asyncHandler(async (req, res) => {
    const agentId = req.user!.id;
    const [profile, available, active] = await Promise.all([
      ensureProfile(agentId),
      db.order.findMany({
        where: { status: 'READY', deliveryAgentId: null },
        orderBy: { updatedAt: 'asc' },
        include: {
          vendor: { select: { name: true } },
          zone: { select: { name: true } },
          customer: { select: { fullName: true } }, // Never expose raw customer phone
        },
      }),
      db.order.findMany({
        where: {
          deliveryAgentId: agentId,
          status: { in: ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
        },
        orderBy: { updatedAt: 'desc' },
        include: {
          vendor: { select: { name: true } },
          zone: { select: { name: true } },
          customer: { select: { fullName: true } },
        },
      }),
    ]);

    const format = (o: (typeof active)[number], includePickup: boolean) => ({
      id: o.id,
      orderRef: o.orderRef,
      status: o.status,
      vendorName: o.vendor.name,
      zoneName: o.zone.name,
      customerFirstName: firstNameOnly(o.customer.fullName),
      deliveryLandmark: o.deliveryLandmark,
      paymentMethod: o.paymentMethod,
      totalTzs: o.totalTzs,
      deliveryFeeTzs: o.deliveryFeeTzs,
      pickupCode: includePickup ? o.pickupCode : undefined, // Never expose deliveryCode to agent
      createdAt: o.createdAt.toISOString(),
    });

    send(res, {
      isAvailable: profile.isAvailable,
      hasActiveOrder: active.length > 0,
      available: available.map(o => format(o, false)),
      active: active.map(o => format(o, o.status === 'ASSIGNED')),
    });
  }));

  router.post('/orders/:id/claim', asyncHandler(async (req, res) => {
    const agentId = req.user!.id;
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const existingActive = await tx.order.count({
        where: {
          deliveryAgentId: agentId,
          status: { in: ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
        },
      });
      if (existingActive > 0) {
        throw new HttpError(409, 'AGENT_BUSY', 'Tayari uko kwenye safari. Kamilisha au achia oda ya sasa kabla ya kuchukua nyingine.');
      }
      const claimed = await tx.order.updateMany({
        where: { id: orderId, status: 'READY', deliveryAgentId: null },
        data: { deliveryAgentId: agentId, status: 'ASSIGNED' },
      });
      if (claimed.count !== 1) {
        throw new HttpError(409, 'ORDER_ALREADY_CLAIMED', 'Oda hii imeshachukuliwa au haiko tayari.');
      }
      await tx.orderStatusHistory.create({
        data: { fromStatus: 'READY', toStatus: 'ASSIGNED', orderId, changedById: agentId },
      });
      return tx.order.findUniqueOrThrow({ where: { id: orderId } });
    });
    emitOrderEvent({ type: 'order.updated', orderId: updated.id, orderRef: updated.orderRef, status: updated.status, deliveryAgentId: agentId });
    send(res, { id: updated.id, orderRef: updated.orderRef, status: updated.status, pickupCode: updated.pickupCode });
  }));

  router.post('/orders/:id/reject', asyncHandler(async (req, res) => {
    const agentId = req.user!.id;
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, deliveryAgentId: agentId } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'ASSIGNED') {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Unaweza kuachia oda kabla haijachukuliwa (ASSIGNED) pekee.');
      }
      const next = await tx.order.update({
        where: { id: order.id },
        data: { deliveryAgentId: null, status: 'READY' },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: 'ASSIGNED',
          toStatus: 'READY',
          changedById: agentId,
          note: 'Agent amekataa/ameachia oda',
        },
      });
      return next;
    });
    send(res, { id: updated.id, orderRef: updated.orderRef, status: updated.status });
  }));

  router.post('/orders/:id/out-for-delivery', asyncHandler(async (req, res) => {
    const agentId = req.user!.id;
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, deliveryAgentId: agentId } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'PICKED_UP') {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Oda lazima ichukuliwe mgahawani kabla ya kuanza safari.');
      }
      const next = await tx.order.update({ where: { id: order.id }, data: { status: 'OUT_FOR_DELIVERY' } });
      await tx.orderStatusHistory.create({
        data: { fromStatus: 'PICKED_UP', toStatus: 'OUT_FOR_DELIVERY', orderId: order.id, changedById: agentId },
      });
      return next;
    });
    send(res, { id: updated.id, status: updated.status });
  }));

  router.get('/summary', asyncHandler(async (req, res) => {
    const agentId = req.user!.id;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const sevenDaysAgo = new Date(Date.now() - 6 * 86_400_000);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const [profile, delivered] = await Promise.all([
      ensureProfile(agentId),
      db.order.findMany({
        where: { deliveryAgentId: agentId, status: 'DELIVERED' },
        select: { id: true, deliveryFeeTzs: true, deliveredAt: true, createdAt: true },
      }),
    ]);
    const todayDelivered = delivered.filter(o => (o.deliveredAt ?? o.createdAt) >= startOfToday);
    const dayLabels = ['J2', 'J3', 'J4', 'J5', 'Alh', 'Ijm', 'Jms'];
    const series = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sevenDaysAgo.getTime() + i * 86_400_000);
      const next = new Date(d.getTime() + 86_400_000);
      const slice = delivered.filter(o => { const t = o.deliveredAt ?? o.createdAt; return t >= d && t < next; });
      return { label: dayLabels[d.getDay()] ?? `${d.getDate()}`, orders: slice.length, revenue: slice.reduce((s, o) => s + o.deliveryFeeTzs, 0) };
    });

    send(res, {
      todayDeliveries: todayDelivered.length,
      todayEarningsTzs: todayDelivered.reduce((s, o) => s + o.deliveryFeeTzs, 0),
      totalDeliveries: delivered.length,
      totalEarningsTzs: delivered.reduce((s, o) => s + o.deliveryFeeTzs, 0),
      rating: profile.ratingCount > 0 ? Number(profile.ratingAvg.toFixed(1)) : 0,
      ratingCount: profile.ratingCount,
      lateRatePct: 0,
      series,
    });
  }));

  router.post('/issues', parseJson, validate(issueSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof issueSchema>;
    const ticket = await db.supportTicket.create({
      data: {
        reporterId: req.user!.id,
        reporterRole: req.user!.role,
        orderId: body.orderId ?? null,
        category: body.category,
        message: body.message,
      },
    });
    send(res, { id: ticket.id, status: ticket.status }, 201);
  }));

  router.post('/orders/:id/deliver', parseJson, validate(deliverSchema), asyncHandler(async (req, res) => {
    const agentId = req.user!.id;
    const orderId = String(req.params.id);
    const { deliveryCode, codConfirmed } = res.locals.validated as z.infer<typeof deliverSchema>;

    const result = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, deliveryAgentId: agentId } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'PICKED_UP' && order.status !== 'OUT_FOR_DELIVERY') {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Oda hii haiwezi kukamilishwa katika hali yake ya sasa.');
      }
      if (!sameCode(order.deliveryCode, deliveryCode)) {
        throw new HttpError(400, 'INVALID_DELIVERY_CODE', 'Delivery code si sahihi.');
      }
      if (order.paymentMethod === 'CASH_ON_DELIVERY' && !codConfirmed) {
        throw new HttpError(400, 'COD_CONFIRMATION_REQUIRED', 'Thibitisha kuwa umepokea pesa taslimu (COD).');
      }
      const updated = await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'DELIVERED',
          deliveredAt: new Date(),
          codConfirmed: Boolean(codConfirmed),
          ...(order.paymentMethod === 'CASH_ON_DELIVERY' ? { paymentStatus: 'PAID' } : {}),
        },
      });
      await tx.orderStatusHistory.create({
        data: { fromStatus: order.status, toStatus: 'DELIVERED', orderId: order.id, changedById: agentId, note: 'Verified delivery code' },
      });
      const commission = await awardFirstOrderCommission(tx, {
        id: updated.id,
        customerId: updated.customerId,
        foodSubtotalTzs: updated.foodSubtotalTzs,
      });
      return { order: updated, commission };
    });

    send(res, {
      id: result.order.id,
      orderRef: result.order.orderRef,
      status: result.order.status,
      commissionAwardedTzs: result.commission?.amountTzs ?? 0,
    });
  }));

  return router;
}
