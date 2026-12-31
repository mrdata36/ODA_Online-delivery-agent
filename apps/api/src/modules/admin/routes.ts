import { json, Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { normalizePhone, passwordSchema, Role } from '@oda/shared';
import type { Env } from '../../config/env.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { hashPassword } from '../../lib/password.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';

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
    const updated = await db.user.update({
      where: { id: targetId },
      data: { isActive },
      select: { id: true, fullName: true, role: true, isActive: true },
    });
    await writeAudit(req.user!, isActive ? 'RESTORE_USER' : 'SUSPEND_USER', 'User', targetId, `${updated.fullName} (${updated.role})`);
    send(res, updated);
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

  router.get('/tickets', asyncHandler(async (_req, res) => {
    const tickets = await db.supportTicket.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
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
      await db.user.update({ where: { id: alert.actorId }, data: { isActive: false } });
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

  router.get('/settings', requireRole('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
    const cfg = await db.systemConfig.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
    send(res, { ...cfg, updatedAt: cfg.updatedAt.toISOString() });
  }));

  router.patch('/settings', requireRole('SUPER_ADMIN'), parseJson, validate(settingsSchema), asyncHandler(async (req, res) => {
    const body = res.locals.validated as z.infer<typeof settingsSchema>;
    const cfg = await db.systemConfig.upsert({ where: { id: 'default' }, update: body, create: { id: 'default', ...body } });
    await writeAudit(req.user!, 'UPDATE_SETTINGS', 'SystemConfig', 'default', JSON.stringify(body));
    send(res, { ...cfg, updatedAt: cfg.updatedAt.toISOString() });
  }));

  router.get('/audit-logs', requireRole('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
    const logs = await db.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    send(res, logs.map(l => ({ ...l, createdAt: l.createdAt.toISOString() })));
  }));

  return router;
}
