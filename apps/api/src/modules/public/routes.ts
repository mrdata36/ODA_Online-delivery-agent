import { randomBytes } from 'node:crypto';
import { json, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '@prisma/client';
import { normalizePhone, passwordSchema } from '@oda/shared';
import type { Env } from '../../config/env.js';
import { firstNameOnly } from '../../lib/antiLeakage.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { hashPassword } from '../../lib/password.js';
import { validate } from '../../middleware/validate.js';
import { emitOrderEvent } from '../events/routes.js';

const roleRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().transform((v, ctx) => {
    try { return normalizePhone(v); } catch { ctx.addIssue({ code: 'custom', message: 'Namba ya simu si sahihi.' }); return z.NEVER; }
  }),
  email: z.string().trim().toLowerCase().email().max(254).optional(),
  password: passwordSchema,
  requestedRole: z.enum(['VENDOR', 'DELIVERY_AGENT', 'REFERRAL_AGENT']),
  restaurantName: z.string().trim().min(2).max(120).optional(),
  zoneId: z.string().min(1).optional(),
  vehicleType: z.enum(['BODA_BODA', 'BICYCLE', 'ON_FOOT']).optional(),
}).strict();

function makeSlug(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'mgahawa';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

function makeReferralCode(fullName: string): string {
  const letters = fullName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'ODA';
  const digits = String(randomBytes(2).readUInt16BE(0) % 900 + 100);
  return `${letters}${digits}`;
}

export type PublicPerformer = {
  id: string;
  name: string;
  role: 'VENDOR' | 'DELIVERY_AGENT' | 'REFERRAL_AGENT';
  roleLabel: string;
  zoneName: string;
  avatarUrl: string | null;
  rating: number;
  ratingCount: number;
  metricCount: number;
  metricLabel: string;
};

export function publicRoutes(db: PrismaClient, env?: Env) {
  const router = Router();
  const parseJson = json({ limit: '16kb', inflate: false });
  const requestLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 15,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Umejaribu mara nyingi. Tafadhali subiri kidogo kisha jaribu tena.', details: [] } },
  });

  // Public list of active delivery zones (used by Vendor access request form).
  router.get('/zones', asyncHandler(async (_req, res) => {
    const zones = await db.campusZone.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, deliveryFeeTzs: true },
    });
    send(res, zones);
  }));

  // Public management access request (creates inactive account pending Admin approval).
  router.post('/role-requests', requestLimiter, parseJson, validate(roleRequestSchema), asyncHandler(async (_req, res) => {
    const body = res.locals.validated as z.infer<typeof roleRequestSchema>;
    const passwordHash = await hashPassword(body.password, env?.BCRYPT_ROUNDS ?? 12);
    try {
      const created = await db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: body.fullName,
            phone: body.phone,
            email: body.email ?? null,
            passwordHash,
            role: body.requestedRole,
            isActive: false,
          },
          select: { id: true, fullName: true, phone: true, email: true, role: true, isActive: true },
        });
        if (body.requestedRole === 'VENDOR') {
          const zone = body.zoneId
            ? await tx.campusZone.findFirst({ where: { id: body.zoneId, isActive: true } })
            : await tx.campusZone.findFirst({ where: { isActive: true }, orderBy: { name: 'asc' } });
          if (!zone) throw new HttpError(400, 'ZONE_NOT_FOUND', 'Hakuna eneo (zone) lililochaguliwa. Wasiliana na Admin.');
          const vendorName = body.restaurantName?.trim() || `${body.fullName} Kitchen`;
          await tx.vendor.create({
            data: {
              ownerId: user.id,
              name: vendorName,
              slug: makeSlug(vendorName),
              zoneId: zone.id,
              phone: body.phone,
              isOpen: false,
            },
          });
        } else if (body.requestedRole === 'DELIVERY_AGENT') {
          await tx.deliveryAgentProfile.create({
            data: {
              userId: user.id,
              vehicleType: body.vehicleType ?? 'BODA_BODA',
              isAvailable: false,
            },
          });
        } else if (body.requestedRole === 'REFERRAL_AGENT') {
          await tx.referralProfile.create({
            data: {
              userId: user.id,
              code: makeReferralCode(body.fullName),
              isApproved: false,
            },
          });
        }
        await tx.supportTicket.create({
          data: {
            reporterId: user.id,
            reporterRole: user.role,
            category: 'ROLE_REQUEST',
            message: `${user.fullName} (${user.phone}) anaomba akaunti ya ${body.requestedRole}${body.restaurantName ? ` — ${body.restaurantName}` : ''}.`,
            status: 'OPEN',
          },
        });
        return user;
      });
      emitOrderEvent({
        type: 'ticket.created',
        title: `Ombi la Akaunti: ${body.requestedRole}`,
        message: `${created.fullName} (${created.phone}) anasubiri idhinisho lako.`,
      });
      send(res, { id: created.id, fullName: created.fullName, role: created.role, status: 'PENDING_APPROVAL' }, 201);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new HttpError(409, 'ACCOUNT_EXISTS', 'Namba ya simu au barua pepe hii tayari imesajiliwa.');
      }
      throw error;
    }
  }));

  // Public aggregate stats only — NEVER expose personal phone numbers or emails.
  router.get('/landing-stats', asyncHandler(async (_req, res) => {
    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);

    const [
      restaurantsCount,
      weeklyOrdersCount,
      zonesCount,
      vendors,
      deliveryAgents,
      referralAgents,
    ] = await Promise.all([
      db.vendor.count({ where: { owner: { isActive: true } } }),
      db.order.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
      db.campusZone.count({ where: { isActive: true } }),
      db.vendor.findMany({
        where: { owner: { isActive: true } },
        select: {
          id: true,
          name: true,
          avatarUrl: true,
          ratingAvg: true,
          ratingCount: true,
          zone: { select: { name: true } },
          _count: { select: { orders: { where: { status: 'DELIVERED' } } } },
        },
        take: 25,
      }),
      db.user.findMany({
        where: { role: 'DELIVERY_AGENT', isActive: true },
        select: {
          id: true,
          fullName: true,
          avatarUrl: true,
          deliveryAgentProfile: { select: { ratingAvg: true, ratingCount: true } },
          _count: { select: { deliveries: { where: { status: 'DELIVERED' } } } },
        },
        take: 25,
      }),
      db.referralProfile.findMany({
        where: { isApproved: true, user: { isActive: true } },
        select: {
          id: true,
          user: { select: { fullName: true, avatarUrl: true } },
          _count: { select: { attributions: true } },
        },
        take: 25,
      }),
    ]);

    const vendorPerformers: PublicPerformer[] = vendors
      .map(v => ({
        id: `vendor-${v.id}`,
        name: v.name,
        role: 'VENDOR' as const,
        roleLabel: 'Mgahawa',
        zoneName: v.zone.name,
        avatarUrl: v.avatarUrl ?? null,
        rating: v.ratingCount > 0 ? Number(v.ratingAvg.toFixed(1)) : 4.8,
        ratingCount: v.ratingCount,
        metricCount: v._count.orders,
        metricLabel: `Oda ${v._count.orders}`,
      }))
      .sort((a, b) => (b.rating * 2 + b.metricCount) - (a.rating * 2 + a.metricCount))
      .slice(0, 2);

    const deliveryPerformers: PublicPerformer[] = deliveryAgents
      .map(a => {
        const avg = a.deliveryAgentProfile?.ratingAvg ?? 0;
        const cnt = a.deliveryAgentProfile?.ratingCount ?? 0;
        return {
          id: `delivery-${a.id}`,
          name: firstNameOnly(a.fullName),
          role: 'DELIVERY_AGENT' as const,
          roleLabel: 'Msafirishaji',
          zoneName: 'Arusha',
          avatarUrl: a.avatarUrl ?? null,
          rating: cnt > 0 ? Number(avg.toFixed(1)) : 4.9,
          ratingCount: cnt,
          metricCount: a._count.deliveries,
          metricLabel: `Safari ${a._count.deliveries}`,
        };
      })
      .sort((a, b) => (b.rating * 2 + b.metricCount) - (a.rating * 2 + a.metricCount))
      .slice(0, 1);

    const referralPerformers: PublicPerformer[] = referralAgents
      .map(r => ({
        id: `referral-${r.id}`,
        name: firstNameOnly(r.user.fullName),
        role: 'REFERRAL_AGENT' as const,
        roleLabel: 'Wakala wa Rufaa',
        zoneName: 'Arusha',
        avatarUrl: r.user.avatarUrl ?? null,
        rating: 4.8,
        ratingCount: 0,
        metricCount: r._count.attributions,
        metricLabel: `Rufaa ${r._count.attributions}`,
      }))
      .sort((a, b) => b.metricCount - a.metricCount)
      .slice(0, 1);

    const topPerformers = [...vendorPerformers, ...deliveryPerformers, ...referralPerformers]
      .sort((a, b) => (b.rating * 2 + b.metricCount) - (a.rating * 2 + a.metricCount))
      .slice(0, 4);

    send(res, {
      restaurantsCount,
      weeklyOrdersCount,
      zonesCount,
      topPerformers,
    });
  }));

  // Public vendor + menu catalog for Customer App (no phone/email exposed).
  router.get('/vendors', asyncHandler(async (_req, res) => {
    const vendors = await db.vendor.findMany({
      where: { owner: { isActive: true } },
      orderBy: [{ ratingAvg: 'desc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        isOpen: true,
        avatarUrl: true,
        ratingAvg: true,
        ratingCount: true,
        zone: { select: { id: true, name: true, deliveryFeeTzs: true } },
        menuItems: {
          orderBy: [{ category: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            description: true,
            priceTzs: true,
            discountPercent: true,
            category: true,
            isAvailable: true,
            imageUrl: true,
          },
        },
      },
    });
    send(res, vendors);
  }));

  return router;
}
