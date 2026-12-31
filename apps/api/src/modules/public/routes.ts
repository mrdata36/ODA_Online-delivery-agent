import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { firstNameOnly } from '../../lib/antiLeakage.js';
import { asyncHandler, send } from '../../lib/http.js';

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

export function publicRoutes(db: PrismaClient) {
  const router = Router();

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
