import { json, raw, Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { Env } from '../../config/env.js';
import { assertNoPhoneLeakage, firstNameOnly, sameCode } from '../../lib/antiLeakage.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { assertValidImage, createStorage, MAX_IMAGE_BYTES, type StorageProvider } from '../../lib/storage.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { emitOrderEvent } from '../events/routes.js';

/** URL-only: base64 data URLs are rejected; images go through POST /menu/image (StorageProvider). */
function isSafeImageUrl(val: string | null | undefined): boolean {
  if (!val) return true;
  if (/^data:/i.test(val)) return false;
  if (val.startsWith('/uploads/') && !val.includes('..')) return val.length <= 256;
  try {
    const parsed = new URL(val);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && val.length <= 1024;
  } catch {
    return false;
  }
}

const acceptSchema = z.object({
  prepTimeMinutes: z.coerce.number().int().min(5).max(120).default(20),
}).strict();

const rejectSchema = z.object({
  note: z.string().trim().max(200).optional(),
}).strict();

const handoffSchema = z.object({
  pickupCode: z.string().regex(/^\d{4}$/, 'Pickup code lazima iwe na tarakimu 4.'),
}).strict();

const createMenuSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional(),
  priceTzs: z.coerce.number().int().min(100).max(1_000_000),
  discountPercent: z.coerce.number().int().min(0).max(90).default(0),
  imageUrl: z.string().nullable().optional().refine(isSafeImageUrl, 'Picha si sahihi.'),
  category: z.string().trim().min(2).max(60),
  isAvailable: z.boolean().optional(),
}).strict();

const updateMenuSchema = z.object({
  isAvailable: z.boolean().optional(),
  priceTzs: z.coerce.number().int().min(100).max(1_000_000).optional(),
  discountPercent: z.coerce.number().int().min(0).max(90).optional(),
  imageUrl: z.string().nullable().optional().refine(isSafeImageUrl, 'Picha si sahihi.'),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).nullable().optional(),
}).strict();

const updateProfileSchema = z.object({
  description: z.string().trim().max(500).nullable().optional(),
  isOpen: z.boolean().optional(),
  avatarUrl: z.string().nullable().optional().refine(isSafeImageUrl, 'Picha si sahihi.'),
}).strict();

export function vendorRoutes(db: PrismaClient, env: Env, storage: StorageProvider = createStorage(env)) {
  const router = Router();
  const parseJson = json({ limit: '16kb', inflate: false });
  const parseLargeJson = json({ limit: '16kb', inflate: false });
  const parseImageBinary = raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_IMAGE_BYTES + 1024 });

  router.use(requireAuth(db, env), requireRole('VENDOR'));

  async function requireVendor(ownerId: string) {
    const vendor = await db.vendor.findFirst({ where: { ownerId } });
    if (!vendor) throw new HttpError(404, 'VENDOR_NOT_FOUND', 'Hakuna mgahawa uliounganishwa na akaunti hii.');
    return vendor;
  }

  router.get('/orders', asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const orders = await db.order.findMany({
      where: {
        vendorId: vendor.id,
        status: { in: ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        customer: { select: { fullName: true } }, // Never expose raw customer phone to vendor
        zone: { select: { name: true } },
        items: { select: { id: true, nameSnapshot: true, quantity: true, unitPriceTzs: true } },
      },
    });
    send(res, {
      vendor: { id: vendor.id, name: vendor.name, isOpen: vendor.isOpen, description: vendor.description },
      orders: orders.map(o => ({
        id: o.id,
        orderRef: o.orderRef,
        status: o.status,
        customerFirstName: firstNameOnly(o.customer.fullName),
        zoneName: o.zone.name,
        deliveryLandmark: o.deliveryLandmark,
        customerNote: o.customerNote,
        foodSubtotalTzs: o.foodSubtotalTzs,
        prepTimeMinutes: o.prepTimeMinutes,
        items: o.items.map(i => ({ ...i, lineTotalTzs: i.unitPriceTzs * i.quantity })),
        createdAt: o.createdAt.toISOString(),
      })),
    });
  }));

  router.patch('/orders/:id/accept', parseJson, validate(acceptSchema), asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const { prepTimeMinutes } = res.locals.validated as z.infer<typeof acceptSchema>;
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, vendorId: vendor.id } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'PENDING') {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Oda hii haiwezi kukubaliwa katika hali yake ya sasa.');
      }
      const next = await tx.order.update({
        where: { id: order.id },
        data: { status: 'PREPARING', prepTimeMinutes },
      });
      await tx.orderStatusHistory.create({
        data: { fromStatus: 'PENDING', toStatus: 'ACCEPTED', orderId: order.id, changedById: req.user!.id, note: `Prep ${prepTimeMinutes} min` },
      });
      await tx.orderStatusHistory.create({
        data: { fromStatus: 'ACCEPTED', toStatus: 'PREPARING', orderId: order.id, changedById: req.user!.id },
      });
      return next;
    });
    send(res, { id: updated.id, status: updated.status, prepTimeMinutes: updated.prepTimeMinutes });
  }));

  router.patch('/orders/:id/reject', parseJson, validate(rejectSchema), asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const { note } = res.locals.validated as z.infer<typeof rejectSchema>;
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, vendorId: vendor.id } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'PENDING') {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Oda hii haiwezi kukataliwa katika hali yake ya sasa.');
      }
      const next = await tx.order.update({ where: { id: order.id }, data: { status: 'REJECTED' } });
      await tx.orderStatusHistory.create({
        data: { fromStatus: 'PENDING', toStatus: 'REJECTED', orderId: order.id, changedById: req.user!.id, note },
      });
      return next;
    });
    send(res, { id: updated.id, status: updated.status });
  }));

  router.patch('/orders/:id/ready', asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, vendorId: vendor.id } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'PREPARING' && order.status !== 'ACCEPTED') {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Oda hii haiwezi kuwekwa tayari katika hali yake ya sasa.');
      }
      const next = await tx.order.update({ where: { id: order.id }, data: { status: 'READY' } });
      await tx.orderStatusHistory.create({
        data: { fromStatus: order.status, toStatus: 'READY', orderId: order.id, changedById: req.user!.id },
      });

      // Check if any Delivery Agent is currently free (online & zero active orders).
      const onlineAgents = await tx.deliveryAgentProfile.findMany({
        where: { isAvailable: true, user: { isActive: true } },
        select: { userId: true },
      });
      const busyAgentRows = onlineAgents.length
        ? await tx.order.groupBy({
            by: ['deliveryAgentId'],
            where: {
              deliveryAgentId: { in: onlineAgents.map(a => a.userId) },
              status: { in: ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
            },
          })
        : [];
      const busySet = new Set(busyAgentRows.map(b => b.deliveryAgentId).filter(Boolean));
      const freeCount = onlineAgents.filter(a => !busySet.has(a.userId)).length;
      if (freeCount === 0) {
        await tx.orderStatusHistory.create({
          data: {
            fromStatus: 'READY',
            toStatus: 'READY',
            orderId: order.id,
            changedById: req.user!.id,
            note: 'Chakula kiko tayari. Wasafirishaji wote wako kwenye safari kwa sasa — oda yako itachukuliwa punde mmoja akimaliza.',
          },
        });
      }
      return { next, freeCount };
    });
    emitOrderEvent({
      type: 'order.updated',
      orderId: updated.next.id,
      orderRef: updated.next.orderRef,
      status: updated.next.status,
      vendorId: vendor.id,
      title: `Oda Tayari: ${updated.next.orderRef}`,
      message: `${vendor.name} — tayari kuchukuliwa`,
    });
    send(res, { id: updated.next.id, status: updated.next.status, freeAgents: updated.freeCount });
  }));

  router.post('/orders/:id/handoff', parseJson, validate(handoffSchema), asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const { pickupCode } = res.locals.validated as z.infer<typeof handoffSchema>;
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, vendorId: vendor.id } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      if (order.status !== 'ASSIGNED') {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Oda lazima ikabidhiwe msafirishaji kabla ya kuthibitisha pickup code.');
      }
      if (!sameCode(order.pickupCode, pickupCode)) {
        throw new HttpError(400, 'INVALID_PICKUP_CODE', 'Pickup code si sahihi.');
      }
      const next = await tx.order.update({ where: { id: order.id }, data: { status: 'PICKED_UP' } });
      await tx.orderStatusHistory.create({
        data: { fromStatus: 'ASSIGNED', toStatus: 'PICKED_UP', orderId: order.id, changedById: req.user!.id, note: 'Verified pickup code' },
      });
      return next;
    });
    send(res, { id: updated.id, status: updated.status });
  }));

  router.get('/summary', asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const sevenDaysAgo = new Date(now - 6 * 86_400_000);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const [orders, alerts] = await Promise.all([
      db.order.findMany({
        where: { vendorId: vendor.id },
        include: { items: { select: { nameSnapshot: true, quantity: true, unitPriceTzs: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      db.leakageAlert.findMany({ where: { actorId: req.user!.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);

    const todayOrders = orders.filter(o => o.createdAt >= startOfToday);
    const delivered = orders.filter(o => o.status === 'DELIVERED');
    const todayRevenueTzs = todayOrders.filter(o => o.status === 'DELIVERED').reduce((s, o) => s + o.foodSubtotalTzs, 0);
    const totalRevenueTzs = delivered.reduce((s, o) => s + o.foodSubtotalTzs, 0);
    const preps = orders.filter(o => o.prepTimeMinutes != null).map(o => o.prepTimeMinutes!);
    const avgPrepMin = preps.length ? Math.round(preps.reduce((a, b) => a + b, 0) / preps.length) : 20;

    // Returning customers
    const byCustomer = new Map<string, number>();
    for (const o of orders) byCustomer.set(o.customerId, (byCustomer.get(o.customerId) ?? 0) + 1);
    const totalCustomers = byCustomer.size;
    const returningCustomers = Array.from(byCustomer.values()).filter(c => c > 1).length;
    const returningPct = totalCustomers ? Math.round((returningCustomers / totalCustomers) * 100) : 0;

    // Top items
    const itemTotals = new Map<string, { name: string; qty: number; revenueTzs: number }>();
    for (const o of delivered) {
      for (const item of o.items) {
        const cur = itemTotals.get(item.nameSnapshot) ?? { name: item.nameSnapshot, qty: 0, revenueTzs: 0 };
        cur.qty += item.quantity;
        cur.revenueTzs += item.quantity * item.unitPriceTzs;
        itemTotals.set(item.nameSnapshot, cur);
      }
    }

    const dayLabels = ['J2', 'J3', 'J4', 'J5', 'Alh', 'Ijm', 'Jms'];
    const series = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sevenDaysAgo.getTime() + i * 86_400_000);
      const next = new Date(d.getTime() + 86_400_000);
      const slice = orders.filter(o => o.createdAt >= d && o.createdAt < next);
      return { label: dayLabels[d.getDay()] ?? `${d.getDate()}`, orders: slice.length, revenue: slice.reduce((s, o) => s + o.foodSubtotalTzs, 0) };
    });

    send(res, {
      vendor: { id: vendor.id, name: vendor.name, isOpen: vendor.isOpen, description: vendor.description },
      kpis: {
        pendingToday: todayOrders.filter(o => o.status === 'PENDING').length,
        activeToday: todayOrders.filter(o => ['ACCEPTED', 'PREPARING', 'READY', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'].includes(o.status)).length,
        deliveredToday: todayOrders.filter(o => o.status === 'DELIVERED').length,
        cancelledCount: orders.filter(o => o.status === 'CANCELLED' || o.status === 'REJECTED').length,
        todayRevenueTzs,
        totalRevenueTzs,
        avgPrepMin,
        rating: vendor.ratingCount > 0 ? Number(vendor.ratingAvg.toFixed(1)) : 0,
        ratingCount: vendor.ratingCount,
        returningCustomers,
        returningPct,
      },
      topItems: Array.from(itemTotals.values()).sort((a, b) => b.qty - a.qty).slice(0, 5),
      series,
      policyWarnings: alerts.map(a => ({ id: a.id, source: a.source, snippet: a.snippet, matchedPattern: a.matchedPattern, createdAt: a.createdAt.toISOString() })),
    });
  }));

  router.post('/menu/image', parseImageBinary, asyncHandler(async (req, res) => {
    const { buffer, ext } = assertValidImage(req.body);
    const imageUrl = await storage.upload({ buffer, ext, folder: 'menu', prefix: req.user!.id });
    send(res, { imageUrl }, 201);
  }));

  router.post('/menu', parseLargeJson, validate(createMenuSchema), asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const body = res.locals.validated as z.infer<typeof createMenuSchema>;
    await assertNoPhoneLeakage(db, { actorId: req.user!.id, actorRole: req.user!.role, source: 'MENU_ITEM_NAME', text: body.name });
    await assertNoPhoneLeakage(db, { actorId: req.user!.id, actorRole: req.user!.role, source: 'MENU_ITEM_DESCRIPTION', text: body.description });
    const created = await db.menuItem.create({
      data: {
        vendorId: vendor.id,
        name: body.name,
        description: body.description,
        priceTzs: body.priceTzs,
        discountPercent: body.discountPercent ?? 0,
        imageUrl: body.imageUrl ?? null,
        category: body.category,
        isAvailable: body.isAvailable ?? true,
      },
    });
    emitOrderEvent({ type: 'menu.updated', vendorId: vendor.id });
    send(res, created, 201);
  }));

  router.delete('/menu/:itemId', asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const itemId = String(req.params.itemId);
    const item = await db.menuItem.findFirst({ where: { id: itemId, vendorId: vendor.id } });
    if (!item) throw new HttpError(404, 'MENU_ITEM_NOT_FOUND', 'Chakula hakikupatikana.');
    await db.menuItem.delete({ where: { id: item.id } });
    send(res, { deleted: true, id: item.id });
  }));

  router.get('/menu', asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const menu = await db.menuItem.findMany({
      where: { vendorId: vendor.id },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    send(res, menu);
  }));

  router.patch('/menu/:itemId', parseLargeJson, validate(updateMenuSchema), asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const itemId = String(req.params.itemId);
    const body = res.locals.validated as z.infer<typeof updateMenuSchema>;
    const item = await db.menuItem.findFirst({ where: { id: itemId, vendorId: vendor.id } });
    if (!item) throw new HttpError(404, 'MENU_ITEM_NOT_FOUND', 'Chakula hakikupatikana.');

    await assertNoPhoneLeakage(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      source: 'MENU_ITEM_NAME',
      targetId: item.id,
      text: body.name,
    });
    await assertNoPhoneLeakage(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      source: 'MENU_ITEM_DESCRIPTION',
      targetId: item.id,
      text: body.description ?? undefined,
    });

    const updated = await db.menuItem.update({
      where: { id: item.id },
      data: body,
    });
    send(res, updated);
  }));

  router.patch('/profile', parseLargeJson, validate(updateProfileSchema), asyncHandler(async (req, res) => {
    const vendor = await requireVendor(req.user!.id);
    const body = res.locals.validated as z.infer<typeof updateProfileSchema>;
    await assertNoPhoneLeakage(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      source: 'VENDOR_BIO',
      targetId: vendor.id,
      text: body.description ?? undefined,
    });
    const updated = await db.vendor.update({ where: { id: vendor.id }, data: body });
    send(res, { id: updated.id, name: updated.name, description: updated.description, isOpen: updated.isOpen });
  }));

  return router;
}
