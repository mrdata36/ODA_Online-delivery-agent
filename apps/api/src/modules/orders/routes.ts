import { json, Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { ALLOWED_ORDER_TRANSITIONS, OrderStatus, PaymentMethod } from '@oda/shared';
import type { Env } from '../../config/env.js';
import { generateHandoffCode } from '../../lib/antiLeakage.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { generateOrderRef } from '../../lib/orderRef.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { emitOrderEvent } from '../events/routes.js';
import { awardFirstOrderCommission } from '../referrals/service.js';

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(300).optional(),
}).strict();

const createOrderSchema = z.object({
  vendorId: z.string().min(1).optional(),
  vendorSlug: z.string().min(1).optional(),
  zoneId: z.string().min(1).optional(),
  zoneName: z.string().min(1).optional(),
  deliveryLandmark: z.string().trim().min(2).max(200),
  customerNote: z.string().trim().max(300).optional(),
  paymentMethod: PaymentMethod.default('CASH_ON_DELIVERY'),
  items: z.array(z.object({
    menuItemId: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(160).optional(),
    unitPriceTzs: z.coerce.number().int().min(0).max(5_000_000).optional(),
    quantity: z.coerce.number().int().min(1).max(99),
  }).strict()).min(1).max(50),
}).strict();

const updateStatusSchema = z.object({
  status: OrderStatus,
  note: z.string().trim().max(240).optional(),
}).strict();

const customerOrderInclude = {
  vendor: { select: { id: true, name: true, slug: true, avatarUrl: true, ratingAvg: true, ratingCount: true } },
  zone: { select: { id: true, name: true } },
  items: { select: { id: true, menuItemId: true, nameSnapshot: true, unitPriceTzs: true, quantity: true } },
  review: { select: { id: true, rating: true, comment: true, createdAt: true } },
  history: {
    orderBy: { createdAt: 'asc' as const },
    select: { id: true, fromStatus: true, toStatus: true, note: true, createdAt: true },
  },
};

function toCustomerOrder(order: {
  id: string;
  orderRef: string;
  status: OrderStatus;
  foodSubtotalTzs: number;
  deliveryFeeTzs: number;
  totalTzs: number;
  paymentMethod: string;
  paymentStatus: string;
  deliveryLandmark: string;
  customerNote: string | null;
  deliveryCode: string | null;
  deliveryAgentId?: string | null;
  createdAt: Date;
  updatedAt: Date;
  deliveredAt: Date | null;
  vendor: { id: string; name: string; slug: string; avatarUrl?: string | null; ratingAvg?: number; ratingCount?: number };
  zone: { id: string; name: string };
  items: { id: string; menuItemId: string; nameSnapshot: string; unitPriceTzs: number; quantity: number }[];
  review?: { id: string; rating: number; comment: string | null; createdAt: Date } | null;
  history?: { id: string; fromStatus: OrderStatus | null; toStatus: OrderStatus; note: string | null; createdAt: Date }[];
}, extra?: { isFirstDeliveredOrder?: boolean }) {
  const busyNote = order.status === 'READY' && !order.deliveryAgentId
    ? (order.history?.slice().reverse().find(h => h.note && h.note.includes('Wasafirishaji wote'))?.note ?? null)
    : null;
  // Never expose pickupCode or raw vendor/rider phone numbers to the customer.
  return {
    id: order.id,
    orderRef: order.orderRef,
    status: order.status,
    foodSubtotalTzs: order.foodSubtotalTzs,
    deliveryFeeTzs: order.deliveryFeeTzs,
    totalTzs: order.totalTzs,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    deliveryLandmark: order.deliveryLandmark,
    customerNote: order.customerNote,
    deliveryCode: order.deliveryCode,
    systemNotice: busyNote,
    isFirstDeliveredOrder: Boolean(extra?.isFirstDeliveredOrder),
    vendor: order.vendor,
    zone: order.zone,
    items: order.items.map(i => ({
      id: i.id,
      menuItemId: i.menuItemId,
      nameSnapshot: i.nameSnapshot,
      unitPriceTzs: i.unitPriceTzs,
      quantity: i.quantity,
      lineTotalTzs: i.unitPriceTzs * i.quantity,
    })),
    review: order.review ? { ...order.review, createdAt: order.review.createdAt.toISOString() } : null,
    ...(order.history
      ? { history: order.history.map(h => ({ ...h, createdAt: h.createdAt.toISOString() })) }
      : {}),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
  };
}

export function orderRoutes(db: PrismaClient, env: Env) {
  const router = Router();
  const parseJson = json({ limit: '16kb', inflate: false });
  router.use(requireAuth(db, env));

  router.get('/me', asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const orders = await db.order.findMany({
      where: { customerId: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: customerOrderInclude,
    });
    const deliveredOrders = orders.filter(o => o.status === 'DELIVERED');
    const firstDeliveredId = deliveredOrders.length === 1 ? deliveredOrders[0]!.id : null;
    send(res, orders.map(o => toCustomerOrder(o, { isFirstDeliveredOrder: o.id === firstDeliveredId })));
  }));

  router.get('/:refOrId', asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const refOrId = String(req.params.refOrId).trim();
    const order = await db.order.findFirst({
      where: {
        customerId: req.user.id,
        OR: [{ id: refOrId }, { orderRef: refOrId }],
      },
      include: customerOrderInclude,
    });
    if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
    let isFirstDeliveredOrder = false;
    if (order.status === 'DELIVERED') {
      const count = await db.order.count({ where: { customerId: req.user.id, status: 'DELIVERED' } });
      isFirstDeliveredOrder = count === 1;
    }
    send(res, toCustomerOrder(order, { isFirstDeliveredOrder }));
  }));

  router.post('/:refOrId/cancel', asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const customerId = req.user.id;
    const refOrId = String(req.params.refOrId).trim();

    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          customerId,
          OR: [{ id: refOrId }, { orderRef: refOrId }],
        },
      });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      const cancellable = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY'];
      if (!cancellable.includes(order.status)) {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Huwezi kughairi oda hii katika hali yake ya sasa.');
      }

      const next = await tx.order.update({
        where: { id: order.id },
        data: { status: 'CANCELLED' },
        include: customerOrderInclude,
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: 'CANCELLED',
          changedById: customerId,
          note: 'Cancelled by customer',
        },
      });
      return tx.order.findUniqueOrThrow({ where: { id: next.id }, include: customerOrderInclude });
    });

    emitOrderEvent({
      type: 'order.updated',
      orderId: updated.id,
      orderRef: updated.orderRef,
      status: updated.status,
      vendorId: updated.vendorId,
      customerId,
    });
    send(res, toCustomerOrder(updated));
  }));

  router.post('/:refOrId/review', parseJson, validate(reviewSchema), asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const customerId = req.user.id;
    const refOrId = String(req.params.refOrId).trim();
    const { rating, comment } = res.locals.validated as z.infer<typeof reviewSchema>;

    const result = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { customerId, OR: [{ id: refOrId }, { orderRef: refOrId }] },
        include: { review: true },
      });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'DELIVERED') {
        throw new HttpError(400, 'ORDER_NOT_DELIVERED', 'Unaweza kutathmini oda baada ya kufikishwa (DELIVERED) pekee.');
      }
      if (order.review) {
        throw new HttpError(409, 'ALREADY_REVIEWED', 'Oda hii tayari imeshatathminiwa.');
      }

      const review = await tx.review.create({
        data: {
          orderId: order.id,
          customerId,
          vendorId: order.vendorId,
          deliveryAgentId: order.deliveryAgentId,
          rating,
          comment: comment || null,
        },
      });

      const vendorAgg = await tx.review.aggregate({
        where: { vendorId: order.vendorId },
        _avg: { rating: true },
        _count: { id: true },
      });
      await tx.vendor.update({
        where: { id: order.vendorId },
        data: {
          ratingAvg: Number((vendorAgg._avg.rating ?? 0).toFixed(2)),
          ratingCount: vendorAgg._count.id,
        },
      });

      if (order.deliveryAgentId) {
        const agentAgg = await tx.review.aggregate({
          where: { deliveryAgentId: order.deliveryAgentId },
          _avg: { rating: true },
          _count: { id: true },
        });
        await tx.deliveryAgentProfile.updateMany({
          where: { userId: order.deliveryAgentId },
          data: {
            ratingAvg: Number((agentAgg._avg.rating ?? 0).toFixed(2)),
            ratingCount: agentAgg._count.id,
          },
        });
      }

      return {
        review: { ...review, createdAt: review.createdAt.toISOString() },
        vendorId: order.vendorId,
        orderRef: order.orderRef,
        vendorRatingAvg: Number((vendorAgg._avg.rating ?? 0).toFixed(2)),
        vendorRatingCount: vendorAgg._count.id,
      };
    });

    emitOrderEvent({ type: 'review.created', orderRef: result.orderRef, vendorId: result.vendorId });
    send(res, result, 201);
  }));

  router.post('/', parseJson, validate(createOrderSchema), asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const customerId = req.user.id;
    const input = res.locals.validated as z.infer<typeof createOrderSchema>;

    const created = await db.$transaction(async (tx) => {
      const vendorKey = input.vendorId ?? input.vendorSlug;
      let vendor = vendorKey
        ? await tx.vendor.findFirst({
            where: {
              OR: [
                ...(input.vendorId ? [{ id: input.vendorId }] : []),
                ...(input.vendorSlug ? [{ slug: input.vendorSlug }] : []),
                { slug: vendorKey },
              ],
            },
          })
        : null;
      if (!vendor) {
        vendor = await tx.vendor.findFirst({ orderBy: { createdAt: 'asc' } });
      }
      if (!vendor) throw new HttpError(404, 'VENDOR_NOT_FOUND', 'Hakuna mgahawa unaopatikana kwa sasa.');

      let zone = input.zoneId
        ? await tx.campusZone.findUnique({ where: { id: input.zoneId } })
        : null;
      if (!zone && input.zoneName) {
        zone = await tx.campusZone.findFirst({
          where: { name: { equals: input.zoneName, mode: 'insensitive' } },
        });
      }
      if (!zone) {
        zone = await tx.campusZone.findFirst({ orderBy: { name: 'asc' } });
      }
      if (!zone) throw new HttpError(404, 'ZONE_NOT_FOUND', 'Hakuna eneo la ufikishaji linalopatikana kwa sasa.');

      const menuIds = input.items.map(i => i.menuItemId).filter((id): id is string => Boolean(id));
      const matchedMenuItems = menuIds.length
        ? await tx.menuItem.findMany({ where: { id: { in: menuIds }, vendorId: vendor.id } })
        : [];
      const menuMap = new Map(matchedMenuItems.map(m => [m.id, m]));

      const fallbackMenuItem =
        (await tx.menuItem.findFirst({ where: { vendorId: vendor.id }, orderBy: { createdAt: 'asc' } }))
        ?? (await tx.menuItem.findFirst({ orderBy: { createdAt: 'asc' } }));

      let foodSubtotalTzs = 0;
      const orderItems = input.items.map(line => {
        const matched = line.menuItemId ? menuMap.get(line.menuItemId) : undefined;
        const resolved = matched ?? fallbackMenuItem;
        if (!resolved) {
          throw new HttpError(400, 'ITEM_UNAVAILABLE', `Chakula "${line.name ?? 'kilichochaguliwa'}" hakipatikani kwa sasa.`);
        }
        const nameSnapshot = matched ? matched.name : (line.name ?? resolved.name);
        const unitPriceTzs = matched
          ? (matched.discountPercent > 0
              ? Math.round((matched.priceTzs * (100 - matched.discountPercent)) / 100)
              : matched.priceTzs)
          : (line.unitPriceTzs ?? resolved.priceTzs);
        foodSubtotalTzs += unitPriceTzs * line.quantity;
        return {
          menuItemId: resolved.id,
          nameSnapshot,
          unitPriceTzs,
          quantity: line.quantity,
        };
      });

      const orderRef = await generateOrderRef(tx);
      const deliveryFeeTzs = zone.deliveryFeeTzs;
      const totalTzs = foodSubtotalTzs + deliveryFeeTzs;
      const pickupCode = generateHandoffCode();
      const deliveryCode = generateHandoffCode();

      const order = await tx.order.create({
        data: {
          orderRef,
          customerId,
          vendorId: vendor.id,
          zoneId: zone.id,
          foodSubtotalTzs,
          deliveryFeeTzs,
          totalTzs,
          paymentMethod: input.paymentMethod,
          deliveryLandmark: input.deliveryLandmark,
          customerNote: input.customerNote,
          pickupCode,
          deliveryCode,
          items: { create: orderItems },
          history: {
            create: {
              fromStatus: null,
              toStatus: 'PENDING',
              changedById: customerId,
              note: 'Order placed',
            },
          },
        },
        include: customerOrderInclude,
      });
      return toCustomerOrder(order);
    });

    emitOrderEvent({
      type: 'order.created',
      orderId: created.id,
      orderRef: created.orderRef,
      status: created.status,
      vendorId: created.vendor.id,
      customerId,
      title: `Oda Mpya: ${created.orderRef}`,
      message: `${created.vendor.name} → ${created.zone.name}`,
    });
    send(res, created, 201);
  }));

  return router;
}

export function adminOrderRoutes(db: PrismaClient, env: Env) {
  const router = Router();
  const parseJson = json({ limit: '16kb', inflate: false });
  router.use(requireAuth(db, env), requireRole('ADMIN', 'SUPER_ADMIN', 'VENDOR'));

  router.get('/', asyncHandler(async (_req, res) => {
    const orders = await db.order.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        vendor: { select: { id: true, name: true } },
        zone: { select: { id: true, name: true } },
        deliveryAgent: { select: { id: true, fullName: true } },
        items: { select: { id: true, nameSnapshot: true, quantity: true, unitPriceTzs: true } },
        commission: {
          select: { id: true, amountTzs: true, status: true, maturesAt: true },
        },
      },
    });
    send(res, orders.map(o => ({
      ...o,
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
      deliveredAt: o.deliveredAt?.toISOString() ?? null,
      items: o.items.map(item => ({ ...item, lineTotalTzs: item.unitPriceTzs * item.quantity })),
      commission: o.commission ? { ...o.commission, maturesAt: o.commission.maturesAt.toISOString() } : null,
      allowedNextStatuses: ALLOWED_ORDER_TRANSITIONS[o.status],
    })));
  }));

  router.patch('/:id/status', parseJson, validate(updateStatusSchema), asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const actorId = req.user.id;
    const orderId = String(req.params.id);
    const { status: nextStatus, note } = res.locals.validated as z.infer<typeof updateStatusSchema>;

    const result = await db.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      const allowed = ALLOWED_ORDER_TRANSITIONS[order.status];
      if (!allowed.includes(nextStatus)) {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Hali ya oda hairuhusu mabadiliko haya.');
      }

      const updated = await tx.order.update({
        where: { id: order.id },
        data: {
          status: nextStatus,
          ...(nextStatus === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: nextStatus,
          changedById: actorId,
          note,
        },
      });

      let commission = null;
      if (nextStatus === 'DELIVERED') {
        commission = await awardFirstOrderCommission(tx, {
          id: updated.id,
          customerId: updated.customerId,
          foodSubtotalTzs: updated.foodSubtotalTzs,
        });
      }

      return {
        order: {
          id: updated.id,
          orderRef: updated.orderRef,
          status: updated.status,
          foodSubtotalTzs: updated.foodSubtotalTzs,
          deliveryFeeTzs: updated.deliveryFeeTzs,
          totalTzs: updated.totalTzs,
          deliveredAt: updated.deliveredAt?.toISOString() ?? null,
          allowedNextStatuses: ALLOWED_ORDER_TRANSITIONS[updated.status],
        },
        commission: commission ? {
          id: commission.id,
          amountTzs: commission.amountTzs,
          status: commission.status,
          maturesAt: commission.maturesAt.toISOString(),
        } : null,
      };
    });

    send(res, result);
  }));

  return router;
}
