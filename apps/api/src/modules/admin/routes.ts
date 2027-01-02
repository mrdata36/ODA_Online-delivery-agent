import { randomBytes } from 'node:crypto';
import { json, Router } from 'express';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '@prisma/client';
import { normalizePhone, passwordSchema, Role } from '@oda/shared';
import type { Env } from '../../config/env.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { hashPassword } from '../../lib/password.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { emitOrderEvent } from '../events/routes.js';

const userStatusSchema = z.object({ isActive: z.boolean() }).strict();
const voidCommissionSchema = z.object({ voidReason: z.string().trim().min(2).max(200) }).strict();
const zoneSchema = z.object({
  name: z.string().trim().min(2).max(120),
  deliveryFeeTzs: z.coerce.number().int().min(0).max(50_000),
  isActive: z.boolean().optional(),
}).strict();
const resolveTicketSchema = z.object({
  status: z.enum(['RESOLVED', 'OPEN']),
  resolutionNote: z.string().trim().max(300).optional(),
}).strict();
const assignOrderSchema = z.object({ deliveryAgentId: z.string().min(1) }).strict();
const createAdminSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().transform((v, ctx) => {
    try { return normalizePhone(v); } catch { ctx.addIssue({ code: 'custom', message: 'Namba ya simu si sahihi.' }); return z.NEVER; }
  }),
  email: z.string().trim().toLowerCase().email().max(254),
  password: passwordSchema,
  role: z.enum(['ADMIN', 'SUPER_ADMIN']).default('ADMIN'),
}).strict();
const changeRoleSchema = z.object({ role: Role }).strict();
const settingsSchema = z.object({
  firstOrderCommissionPct: z.coerce.number().int().min(0).max(30).optional(),
  repeatOrderCommissionPct: z.coerce.number().int().min(0).max(20).optional(),
  commissionMaturityDays: z.coerce.number().int().min(0).max(60).optional(),
  repeatWindowDays: z.coerce.number().int().min(1).max(180).optional(),
  orderAcceptTimeoutSec: z.coerce.number().int().min(30).max(600).optional(),
}).strict();
const updateVendorSchema = z.object({
  zoneId: z.string().min(1).optional(),
  isOpen: z.boolean().optional(),
}).strict();
const updatePaymentSchema = z.object({
  paymentStatus: z.enum(['UNPAID', 'PENDING_CONFIRMATION', 'PAID', 'REFUNDED']),
  paymentRef: z.string().trim().max(120).optional(),
  codConfirmed: z.boolean().optional(),
}).strict();
const leakageActionSchema = z.object({
  action: z.enum(['WARN', 'DOWNRANK', 'SUSPEND']),
  note: z.string().trim().max(240).optional(),
}).strict();
const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().transform((v, ctx) => {
    try { return normalizePhone(v); } catch { ctx.addIssue({ code: 'custom', message: 'Namba ya simu si sahihi.' }); return z.NEVER; }
  }),
  email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
  password: passwordSchema,
  role: Role,
  isActive: z.boolean().default(true),
  restaurantName: z.string().trim().min(2).max(120).optional(),
  zoneId: z.string().min(1).optional(),
  vehicleType: z.enum(['BODA_BODA', 'BICYCLE', 'ON_FOOT']).optional(),
}).strict();
const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().transform((v, ctx) => {
    try { return normalizePhone(v); } catch { ctx.addIssue({ code: 'custom', message: 'Namba ya simu si sahihi.' }); return z.NEVER; }
  }).optional(),
  email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
  password: passwordSchema.optional(),
  role: Role.optional(),
  isActive: z.boolean().optional(),
}).strict();
const announcementSchema = z.object({
  title: z.string().trim().min(2).max(120),
  message: z.string().trim().min(2).max(800),
  targetRole: z.enum(['ALL', 'CUSTOMER', 'VENDOR', 'DELIVERY_AGENT', 'REFERRAL_AGENT', 'ADMIN', 'SUPER_ADMIN']).default('ALL'),
}).strict();
const updateAnnouncementSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  message: z.string().trim().min(2).max(800).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
}).strict();

function makeVendorSlug(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'mgahawa';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

function makeRefCode(fullName: string): string {
  const letters = fullName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'ODA';
  const digits = String(randomBytes(2).readUInt16BE(0) % 900 + 100);
  return `${letters}${digits}`;
}

async function ensureRoleProfile(
  tx: Prisma.TransactionClient,
  user: { id: string; fullName: string; phone: string; role: Role },
  opts?: { restaurantName?: string; zoneId?: string; vehicleType?: 'BODA_BODA' | 'BICYCLE' | 'ON_FOOT'; approve?: boolean },
) {
  if (user.role === 'VENDOR') {
    const existing = await tx.vendor.findFirst({ where: { ownerId: user.id } });
    if (!existing) {
      const zone = opts?.zoneId
        ? await tx.campusZone.findFirst({ where: { id: opts.zoneId } })
        : await tx.campusZone.findFirst({ where: { isActive: true }, orderBy: { name: 'asc' } });
      if (zone) {
        const name = opts?.restaurantName?.trim() || `${user.fullName} Kitchen`;
        await tx.vendor.create({
          data: { ownerId: user.id, name, slug: makeVendorSlug(name), zoneId: zone.id, phone: user.phone, isOpen: false },
        });
      }
    }
  } else if (user.role === 'DELIVERY_AGENT') {
    await tx.deliveryAgentProfile.upsert({
      where: { userId: user.id },
      update: opts?.vehicleType ? { vehicleType: opts.vehicleType } : {},
      create: { userId: user.id, vehicleType: opts?.vehicleType ?? 'BODA_BODA', isAvailable: false },
    });
  } else if (user.role === 'REFERRAL_AGENT') {
    await tx.referralProfile.upsert({
      where: { userId: user.id },
      update: opts?.approve !== undefined ? { isApproved: opts.approve } : {},
      create: { userId: user.id, code: makeRefCode(user.fullName), isApproved: opts?.approve ?? true },
    });
  }
}

export function adminPlatformRoutes(db: PrismaClient, env: Env) {
  const router = Router();
  const parseJson = json({ limit: '16kb', inflate: false });
  router.use(requireAuth(db, env), requireRole('ADMIN', 'SUPER_ADMIN'));

  const writeAudit = (actor: { id: string; role: Role }, action: string, targetType: string, targetId?: string, details?: string) =>
    db.auditLog.create({ data: { actorId: actor.id, actorRole: actor.role, action, targetType, targetId, details } });

  router.get('/overview', asyncHandler(async (req, res) => {
    const now = Date.now();
    const range = typeof req.query.range === 'string' ? req.query.range : 'all';
    const zoneId = typeof req.query.zoneId === 'string' && req.query.zoneId.trim() ? req.query.zoneId.trim() : undefined;
    const sevenDaysAgo = new Date(now - 6 * 86_400_000);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    let since: Date | undefined;
    if (range === 'today') {
      since = new Date(now);
      since.setHours(0, 0, 0, 0);
    } else if (range === '7d') {
      since = sevenDaysAgo;
    } else if (range === '30d') {
      since = new Date(now - 29 * 86_400_000);
      since.setHours(0, 0, 0, 0);
    }

    const orderWhere = {
      ...(since ? { createdAt: { gte: since } } : {}),
      ...(zoneId ? { zoneId } : {}),
    };

    const [orders, usersByRole, vendors, commissions, recentLogs] = await Promise.all([
      db.order.findMany({
        where: orderWhere,
        select: { id: true, orderRef: true, status: true, totalTzs: true, foodSubtotalTzs: true, createdAt: true, deliveredAt: true, vendorId: true },
        orderBy: { createdAt: 'desc' },
      }),
      db.user.groupBy({ by: ['role'], _count: { id: true }, where: { isActive: true } }),
      db.vendor.findMany({ where: zoneId ? { zoneId } : undefined, select: { id: true, name: true, isOpen: true } }),
      db.commission.groupBy({ by: ['status'], _sum: { amountTzs: true } }),
      db.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }),
    ]);

    const roleCount = (r: Role) => usersByRole.find(x => x.role === r)?._count.id ?? 0;
    const delivered = orders.filter(o => o.status === 'DELIVERED');
    const cancelled = orders.filter(o => o.status === 'CANCELLED' || o.status === 'REJECTED');
    const revenueTzs = delivered.reduce((s, o) => s + o.totalTzs, 0);
    const cancelRatePct = orders.length ? Math.round((cancelled.length / orders.length) * 100) : 0;
    const deliveredDurations = delivered
      .filter(o => o.deliveredAt)
      .map(o => (o.deliveredAt!.getTime() - o.createdAt.getTime()) / 60_000);
    const avgDeliveryMin = deliveredDurations.length
      ? Math.round(deliveredDurations.reduce((a, b) => a + b, 0) / deliveredDurations.length)
      : 0;

    // 7-day trend
    const dayLabels = ['J2', 'J3', 'J4', 'J5', 'Alh', 'Ijm', 'Jms'];
    const series = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sevenDaysAgo.getTime() + i * 86_400_000);
      const next = new Date(d.getTime() + 86_400_000);
      const dayOrders = orders.filter(o => o.createdAt >= d && o.createdAt < next);
      return {
        label: dayLabels[d.getDay()] ?? `${d.getDate()}`,
        orders: dayOrders.length,
        revenue: dayOrders.reduce((s, o) => s + o.totalTzs, 0),
      };
    });

    // Top vendors leaderboard
    const vendorStats = vendors.map(v => {
      const vOrders = orders.filter(o => o.vendorId === v.id && o.status === 'DELIVERED');
      return {
        id: v.id,
        name: v.name,
        isOpen: v.isOpen,
        orders: vOrders.length,
        revenueTzs: vOrders.reduce((s, o) => s + o.foodSubtotalTzs, 0),
      };
    }).sort((a, b) => b.revenueTzs - a.revenueTzs).slice(0, 5);

    const totalCommissionsTzs = commissions.reduce((s, c) => s + (c._sum.amountTzs ?? 0), 0);

    send(res, {
      kpis: {
        totalOrders: orders.length,
        deliveredOrders: delivered.length,
        revenueTzs,
        activeCustomers: roleCount('CUSTOMER'),
        activeVendors: roleCount('VENDOR'),
        activeDeliveryAgents: roleCount('DELIVERY_AGENT'),
        activeReferralAgents: roleCount('REFERRAL_AGENT'),
        cancelRatePct,
        avgDeliveryMin,
        totalCommissionsTzs,
      },
      series,
      topVendors: vendorStats,
      recentActivities: recentLogs.length
        ? recentLogs.map(l => ({ id: l.id, title: `${l.action} (${l.targetType})`, subtitle: l.details ?? l.actorRole, createdAt: l.createdAt.toISOString() }))
        : orders.slice(0, 6).map(o => ({ id: o.id, title: `Oda ${o.orderRef} — ${o.status}`, subtitle: `TZS ${o.totalTzs}`, createdAt: o.createdAt.toISOString() })),
    });
  }));

  router.get('/users', asyncHandler(async (req, res) => {
    const roleFilter = typeof req.query.role === 'string' && Role.safeParse(req.query.role).success
      ? (req.query.role as Role)
      : undefined;
    const [users, busyAgents] = await Promise.all([
      db.user.findMany({
        where: roleFilter ? { role: roleFilter } : undefined,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, fullName: true, phone: true, email: true, role: true, isActive: true, createdAt: true,
          vendors: { take: 1, select: { id: true, name: true, zoneId: true, isOpen: true } },
          deliveryAgentProfile: { select: { isAvailable: true, vehicleType: true, ratingAvg: true, ratingCount: true } },
          referralProfile: { select: { id: true, code: true, isApproved: true } },
          _count: { select: { customerOrders: true, deliveries: true } },
        },
      }),
      db.order.groupBy({
        by: ['deliveryAgentId'],
        where: { deliveryAgentId: { not: null }, status: { in: ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] } },
      }),
    ]);
    const busySet = new Set(busyAgents.map(b => b.deliveryAgentId).filter(Boolean));
    send(res, users.map(u => ({
      ...u,
      hasActiveDelivery: busySet.has(u.id),
      createdAt: u.createdAt.toISOString(),
    })));
  }));

  router.patch('/users/:id/status', parseJson, validate(userStatusSchema), asyncHandler(async (req, res) => {
    const { isActive } = res.locals.validated as z.infer<typeof userStatusSchema>;
    const targetId = String(req.params.id);
    if (targetId === req.user!.id && !isActive) {
      throw new HttpError(400, 'CANNOT_SUSPEND_SELF', 'Huwezi kusimamisha akaunti yako mwenyewe.');
    }
    const existing = await db.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, fullName: true } });
    if (!existing) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
    if (existing.role === 'SUPER_ADMIN' && req.user!.role !== 'SUPER_ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'Ni Super Admin pekee anayeweza kumbadilisha Super Admin.');
    }
    const updated = await db.$transaction(async (tx) => {
      const next = await tx.user.update({
        where: { id: targetId },
        data: { isActive, ...(!isActive ? { tokenVersion: { increment: 1 } } : {}) },
        select: { id: true, fullName: true, role: true, isActive: true },
      });
      if (isActive && next.role === 'REFERRAL_AGENT') {
        await tx.referralProfile.updateMany({ where: { userId: next.id }, data: { isApproved: true, approvedById: req.user!.id } });
      }
      return next;
    });
    await writeAudit(req.user!, isActive ? 'RESTORE_USER' : 'SUSPEND_USER', 'User', targetId, `${updated.fullName} (${updated.role})`);
    if (!isActive) {
      await db.userNotification.create({
        data: {
          userId: targetId,
          title: 'Akaunti Imesitishwa',
          message: 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada kwa maelezo zaidi.',
          category: 'alert',
        },
      }).catch(() => undefined);
      emitOrderEvent({
        type: 'account.suspended',
        targetUserId: targetId,
        title: 'Akaunti Imesitishwa',
        message: 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada kwa maelezo zaidi.',
      });
    } else {
      emitOrderEvent({
        type: 'account.restored',
        targetUserId: targetId,
        title: 'Akaunti Imerudishwa',
        message: 'Akaunti yako sasa iko hai tena.',
      });
    }
    send(res, updated);
  }));

  router.post('/users', parseJson, validate(createUserSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof createUserSchema>;
    if (body.role === 'SUPER_ADMIN' && req.user!.role !== 'SUPER_ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'Ni Super Admin pekee anayeweza kumwongeza Super Admin.');
    }
    const passwordHash = await hashPassword(body.password, env.BCRYPT_ROUNDS);
    try {
      const created = await db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: body.fullName,
            phone: body.phone,
            email: body.email ?? null,
            passwordHash,
            role: body.role,
            isActive: body.isActive,
          },
          select: { id: true, fullName: true, phone: true, email: true, role: true, isActive: true, createdAt: true },
        });
        await ensureRoleProfile(tx, user, {
          restaurantName: body.restaurantName,
          zoneId: body.zoneId,
          vehicleType: body.vehicleType,
          approve: body.isActive,
        });
        return user;
      });
      await writeAudit(req.user!, 'CREATE_USER', 'User', created.id, `${created.fullName} (${created.role})`);
      send(res, { ...created, createdAt: created.createdAt.toISOString() }, 201);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new HttpError(409, 'ACCOUNT_EXISTS', 'Namba ya simu au barua pepe hii tayari imesajiliwa.');
      }
      throw error;
    }
  }));

  router.patch('/users/:id', parseJson, validate(updateUserSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof updateUserSchema>;
    const targetId = String(req.params.id);
    const existing = await db.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, fullName: true, phone: true } });
    if (!existing) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
    if ((existing.role === 'SUPER_ADMIN' || body.role === 'SUPER_ADMIN') && req.user!.role !== 'SUPER_ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'Ni Super Admin pekee anayeweza kumbadilisha Super Admin.');
    }
    const passwordHash = body.password ? await hashPassword(body.password, env.BCRYPT_ROUNDS) : undefined;
    try {
      const updated = await db.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: targetId },
          data: {
            ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
            ...(body.phone !== undefined ? { phone: body.phone } : {}),
            ...(body.email !== undefined ? { email: body.email } : {}),
            ...(body.role !== undefined ? { role: body.role } : {}),
            ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
            ...(passwordHash || body.isActive === false ? { ...(passwordHash ? { passwordHash } : {}), tokenVersion: { increment: 1 } } : {}),
          },
          select: { id: true, fullName: true, phone: true, email: true, role: true, isActive: true },
        });
        await ensureRoleProfile(tx, user, { approve: user.isActive });
        return user;
      });
      await writeAudit(req.user!, 'UPDATE_USER', 'User', targetId, `${updated.fullName} (${updated.role})`);
      if (body.isActive === false) {
        emitOrderEvent({
          type: 'account.suspended',
          targetUserId: targetId,
          title: 'Akaunti Imesitishwa',
          message: 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada kwa maelezo zaidi.',
        });
      }
      send(res, updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new HttpError(409, 'ACCOUNT_EXISTS', 'Namba ya simu au barua pepe hii tayari inatumika.');
      }
      throw error;
    }
  }));

  router.delete('/users/:id', asyncHandler(async (req, res) => {
    const targetId = String(req.params.id);
    if (targetId === req.user!.id) {
      throw new HttpError(400, 'CANNOT_DELETE_SELF', 'Huwezi kufuta akaunti yako mwenyewe.');
    }
    const existing = await db.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, fullName: true } });
    if (!existing) throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
    if (existing.role === 'SUPER_ADMIN' && req.user!.role !== 'SUPER_ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'Ni Super Admin pekee anayeweza kumfuta Super Admin.');
    }
    try {
      await db.user.delete({ where: { id: targetId } });
      await writeAudit(req.user!, 'DELETE_USER', 'User', targetId, `${existing.fullName} (${existing.role})`);
      emitOrderEvent({
        type: 'account.suspended',
        targetUserId: targetId,
        title: 'Akaunti Imeondolewa',
        message: 'Akaunti yako imeondolewa na Admin. Wasiliana na timu ya msaada ikiwa una swali.',
      });
      send(res, { id: targetId, deleted: true });
    } catch {
      // If user has historical orders/commissions/referrals, safely deactivate & revoke sessions instead.
      await db.user.update({ where: { id: targetId }, data: { isActive: false, tokenVersion: { increment: 1 } } });
      await writeAudit(req.user!, 'DEACTIVATE_USER', 'User', targetId, `${existing.fullName} (${existing.role}) — history preserved`);
      emitOrderEvent({
        type: 'account.suspended',
        targetUserId: targetId,
        title: 'Akaunti Imesitishwa',
        message: 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada kwa maelezo zaidi.',
      });
      send(res, { id: targetId, deleted: false, deactivated: true });
    }
  }));

  router.patch('/orders/:id/assign', parseJson, validate(assignOrderSchema), asyncHandler(async (req, res) => {
    const { deliveryAgentId } = res.locals.validated as z.infer<typeof assignOrderSchema>;
    const orderId = String(req.params.id);
    const updated = await db.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Oda haikupatikana.');
      const agentBusy = await tx.order.count({
        where: {
          deliveryAgentId,
          id: { not: orderId },
          status: { in: ['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
        },
      });
      if (agentBusy > 0) {
        throw new HttpError(409, 'AGENT_BUSY', 'Msafirishaji huyu tayari yuko kwenye safari.');
      }
      const next = await tx.order.update({ where: { id: orderId }, data: { deliveryAgentId, status: 'ASSIGNED' } });
      await tx.orderStatusHistory.create({
        data: { orderId, fromStatus: order.status, toStatus: 'ASSIGNED', changedById: req.user!.id, note: 'Assigned by admin' },
      });
      return next;
    });
    await writeAudit(req.user!, 'ASSIGN_ORDER', 'Order', orderId, `Agent ${deliveryAgentId}`);
    send(res, { id: updated.id, status: updated.status, deliveryAgentId: updated.deliveryAgentId });
  }));

  router.get('/commissions', asyncHandler(async (_req, res) => {
    const rows = await db.commission.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        order: { select: { orderRef: true } },
        referralProfile: { select: { code: true, user: { select: { fullName: true } } } },
      },
    });
    send(res, rows.map(c => ({
      id: c.id,
      orderRef: c.order.orderRef,
      agentName: c.referralProfile.user.fullName,
      agentCode: c.referralProfile.code,
      baseAmountTzs: c.baseAmountTzs,
      ratePercent: Number(c.ratePercent),
      amountTzs: c.amountTzs,
      status: c.status,
      voidReason: c.voidReason,
      maturesAt: c.maturesAt.toISOString(),
      createdAt: c.createdAt.toISOString(),
    })));
  }));

  router.patch('/commissions/:id/void', parseJson, validate(voidCommissionSchema), asyncHandler(async (req, res) => {
    const { voidReason } = res.locals.validated as z.infer<typeof voidCommissionSchema>;
    const id = String(req.params.id);
    const updated = await db.commission.update({
      where: { id },
      data: { status: 'VOIDED', voidReason },
    });
    await writeAudit(req.user!, 'VOID_COMMISSION', 'Commission', id, voidReason);
    send(res, { id: updated.id, status: updated.status, voidReason: updated.voidReason });
  }));

  router.get('/zones', asyncHandler(async (_req, res) => {
    const zones = await db.campusZone.findMany({ orderBy: { name: 'asc' } });
    send(res, zones);
  }));

  router.post('/zones', parseJson, validate(zoneSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof zoneSchema>;
    const zone = await db.campusZone.create({ data: { name: body.name, deliveryFeeTzs: body.deliveryFeeTzs, isActive: body.isActive ?? true } });
    await writeAudit(req.user!, 'CREATE_ZONE', 'CampusZone', zone.id, `${zone.name} (${zone.deliveryFeeTzs})`);
    send(res, zone, 201);
  }));

  router.patch('/zones/:id', parseJson, validate(zoneSchema.partial()), asyncHandler(async (req, res) => {
    const body = res.locals.validated as Partial<z.infer<typeof zoneSchema>>;
    const id = String(req.params.id);
    const zone = await db.campusZone.update({ where: { id }, data: body });
    await writeAudit(req.user!, 'UPDATE_ZONE', 'CampusZone', id, `${zone.name} (${zone.deliveryFeeTzs})`);
    send(res, zone);
  }));

  router.delete('/zones/:id', asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const [vendorCount, orderCount] = await Promise.all([
      db.vendor.count({ where: { zoneId: id } }),
      db.order.count({ where: { zoneId: id } }),
    ]);
    if (vendorCount > 0 || orderCount > 0) {
      throw new HttpError(409, 'ZONE_IN_USE', 'Eneo hili linatumika na migahawa au oda. Lizime (Zima) badala ya kulifuta.');
    }
    try {
      const deleted = await db.campusZone.delete({ where: { id } });
      await writeAudit(req.user!, 'DELETE_ZONE', 'CampusZone', id, deleted.name);
      send(res, { id, deleted: true });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2003' || error.code === 'P2014')
      ) {
        throw new HttpError(409, 'ZONE_IN_USE', 'Eneo hili linatumika na migahawa au oda. Lizime (Zima) badala ya kulifuta.');
      }
      throw error;
    }
  }));

  // --- Announcements / Matangazo CRUD (zero-migration: stored in support_tickets + fanned out to user_notifications) ---
  router.get('/announcements', asyncHandler(async (_req, res) => {
    const rows = await db.supportTicket.findMany({
      where: { category: { startsWith: 'ANNOUNCEMENT:' } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    send(res, rows.map(r => ({
      id: r.id,
      title: r.resolutionNote || 'Tangazo la ODA',
      message: r.message,
      targetRole: r.category.replace('ANNOUNCEMENT:', '') || 'ALL',
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })));
  }));

  router.post('/announcements', parseJson, validate(announcementSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof announcementSchema>;
    const row = await db.supportTicket.create({
      data: {
        reporterId: req.user!.id,
        reporterRole: req.user!.role,
        category: `ANNOUNCEMENT:${body.targetRole}`,
        resolutionNote: body.title,
        message: body.message,
        status: 'ACTIVE',
      },
    });
    const recipients = await db.user.findMany({
      where: {
        isActive: true,
        ...(body.targetRole !== 'ALL' ? { role: body.targetRole } : {}),
      },
      select: { id: true },
    });
    if (recipients.length) {
      await db.userNotification.createMany({
        data: recipients.map(r => ({
          userId: r.id,
          title: body.title,
          message: body.message,
          category: 'announcement',
        })),
      });
    }
    emitOrderEvent({
      type: 'announcement.created',
      targetRole: body.targetRole,
      title: body.title,
      message: body.message,
    });
    await writeAudit(req.user!, 'CREATE_ANNOUNCEMENT', 'Announcement', row.id, `${body.title} -> ${body.targetRole} (${recipients.length})`);
    send(res, {
      id: row.id,
      title: body.title,
      message: body.message,
      targetRole: body.targetRole,
      status: row.status,
      recipientCount: recipients.length,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }, 201);
  }));

  router.patch('/announcements/:id', parseJson, validate(updateAnnouncementSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof updateAnnouncementSchema>;
    const id = String(req.params.id);
    const existing = await db.supportTicket.findFirst({ where: { id, category: { startsWith: 'ANNOUNCEMENT:' } } });
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Tangazo halikupatikana.');
    const updated = await db.supportTicket.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { resolutionNote: body.title } : {}),
        ...(body.message !== undefined ? { message: body.message } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });
    await writeAudit(req.user!, 'UPDATE_ANNOUNCEMENT', 'Announcement', id, body.title ?? existing.resolutionNote ?? undefined);
    send(res, {
      id: updated.id,
      title: updated.resolutionNote || 'Tangazo la ODA',
      message: updated.message,
      targetRole: updated.category.replace('ANNOUNCEMENT:', '') || 'ALL',
      status: updated.status,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  }));

  router.delete('/announcements/:id', asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await db.supportTicket.findFirst({ where: { id, category: { startsWith: 'ANNOUNCEMENT:' } } });
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Tangazo halikupatikana.');
    await db.supportTicket.delete({ where: { id } });
    await writeAudit(req.user!, 'DELETE_ANNOUNCEMENT', 'Announcement', id, existing.resolutionNote ?? undefined);
    send(res, { id, deleted: true });
  }));

  router.get('/tickets', asyncHandler(async (_req, res) => {
    const tickets = await db.supportTicket.findMany({
      where: { NOT: { category: { startsWith: 'ANNOUNCEMENT:' } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    send(res, tickets.map(t => ({ ...t, createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString() })));
  }));

  router.patch('/vendors/:id', parseJson, validate(updateVendorSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof updateVendorSchema>;
    const id = String(req.params.id);
    const updated = await db.vendor.update({
      where: { id },
      data: body,
      select: { id: true, name: true, zoneId: true, isOpen: true },
    });
    await writeAudit(req.user!, 'UPDATE_VENDOR', 'Vendor', id, JSON.stringify(body));
    send(res, updated);
  }));

  router.get('/payments', asyncHandler(async (_req, res) => {
    const orders = await db.order.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, orderRef: true, status: true, paymentMethod: true, paymentStatus: true,
        paymentRef: true, codConfirmed: true, totalTzs: true, foodSubtotalTzs: true, deliveryFeeTzs: true,
        createdAt: true,
        customer: { select: { fullName: true, phone: true } },
        vendor: { select: { name: true } },
      },
    });
    send(res, orders.map(o => ({ ...o, createdAt: o.createdAt.toISOString() })));
  }));

  router.patch('/payments/:orderId', parseJson, validate(updatePaymentSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof updatePaymentSchema>;
    const orderId = String(req.params.orderId);
    const updated = await db.order.update({
      where: { id: orderId },
      data: {
        paymentStatus: body.paymentStatus,
        ...(body.paymentRef !== undefined ? { paymentRef: body.paymentRef } : {}),
        ...(body.codConfirmed !== undefined ? { codConfirmed: body.codConfirmed } : {}),
      },
      select: { id: true, orderRef: true, paymentStatus: true, paymentRef: true, codConfirmed: true },
    });
    await writeAudit(req.user!, 'UPDATE_PAYMENT', 'Order', orderId, `${updated.orderRef} -> ${body.paymentStatus}${body.paymentRef ? ` (${body.paymentRef})` : ''}`);
    send(res, updated);
  }));

  router.post('/leakage/:id/action', parseJson, validate(leakageActionSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof leakageActionSchema>;
    const id = String(req.params.id);
    const alert = await db.leakageAlert.findUnique({ where: { id } });
    if (!alert) throw new HttpError(404, 'ALERT_NOT_FOUND', 'Tahadhari haikupatikana.');
    if (body.action === 'SUSPEND') {
      await db.user.update({ where: { id: alert.actorId }, data: { isActive: false, tokenVersion: { increment: 1 } } });
      emitOrderEvent({
        type: 'account.suspended',
        targetUserId: alert.actorId,
        title: 'Akaunti Imesitishwa',
        message: body.note || 'Akaunti yako imesitishwa kwa sababu ya tahadhari ya usalama. Wasiliana na timu ya msaada.',
      });
    }
    await writeAudit(req.user!, `LEAKAGE_${body.action}`, 'LeakageAlert', id, body.note ?? `${alert.source}: ${alert.matchedPattern}`);
    send(res, { id, action: body.action, actorId: alert.actorId });
  }));

  router.patch('/tickets/:id/resolve', parseJson, validate(resolveTicketSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof resolveTicketSchema>;
    const id = String(req.params.id);
    const updated = await db.supportTicket.update({ where: { id }, data: body });
    await writeAudit(req.user!, 'RESOLVE_TICKET', 'SupportTicket', id, body.resolutionNote ?? body.status);
    send(res, { ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() });
  }));

  // --- Super Admin ONLY ---
  router.post('/admins', requireRole('SUPER_ADMIN'), parseJson, validate(createAdminSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof createAdminSchema>;
    const passwordHash = await hashPassword(body.password, env.BCRYPT_ROUNDS);
    const created = await db.user.create({
      data: { fullName: body.fullName, phone: body.phone, email: body.email, passwordHash, role: body.role },
      select: { id: true, fullName: true, phone: true, email: true, role: true, isActive: true },
    });
    await writeAudit(req.user!, 'CREATE_ADMIN', 'User', created.id, `${created.fullName} (${created.role})`);
    send(res, created, 201);
  }));

  router.patch('/admins/:id/role', requireRole('SUPER_ADMIN'), parseJson, validate(changeRoleSchema), asyncHandler(async (req, res) => {
    const { role } = res.locals.validated as z.infer<typeof changeRoleSchema>;
    const id = String(req.params.id);
    const updated = await db.user.update({ where: { id }, data: { role }, select: { id: true, fullName: true, role: true } });
    await writeAudit(req.user!, 'CHANGE_ROLE', 'User', id, `${updated.fullName} -> ${role}`);
    send(res, updated);
  }));

  router.delete('/admins/:id', requireRole('SUPER_ADMIN'), asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (id === req.user!.id) {
      throw new HttpError(400, 'CANNOT_DELETE_SELF', 'Huwezi kuondoa akaunti yako mwenyewe ya admin.');
    }
    const updated = await db.user.update({
      where: { id },
      data: { role: 'CUSTOMER', isActive: false },
      select: { id: true, fullName: true, role: true, isActive: true },
    });
    await writeAudit(req.user!, 'REMOVE_ADMIN', 'User', id, updated.fullName);
    send(res, updated);
  }));

  router.get('/settings', asyncHandler(async (_req, res) => {
    const cfg = await db.systemConfig.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
    send(res, { ...cfg, updatedAt: cfg.updatedAt.toISOString() });
  }));

  router.patch('/settings', parseJson, validate(settingsSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof settingsSchema>;
    const cfg = await db.systemConfig.upsert({ where: { id: 'default' }, update: body, create: { id: 'default', ...body } });
    await writeAudit(req.user!, 'UPDATE_SETTINGS', 'SystemConfig', 'default', JSON.stringify(body));
    send(res, { ...cfg, updatedAt: cfg.updatedAt.toISOString() });
  }));

  router.get('/audit-logs', asyncHandler(async (_req, res) => {
    const logs = await db.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    send(res, logs.map(l => ({ ...l, createdAt: l.createdAt.toISOString() })));
  }));

  return router;
}
