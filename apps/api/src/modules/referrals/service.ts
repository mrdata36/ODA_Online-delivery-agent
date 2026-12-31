import { randomInt } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { HttpError } from '../../lib/http.js';

const COMMISSION_RATE_PERCENT = 5;
const MATURITY_WINDOW_MS = 7 * 86_400_000;

type DbLike = PrismaClient | Prisma.TransactionClient;

const allowedPayoutTransitions: Readonly<Record<'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED', readonly ('APPROVED' | 'PAID' | 'REJECTED')[]>> = {
  REQUESTED: ['APPROVED', 'REJECTED'],
  APPROVED: ['PAID', 'REJECTED'],
  PAID: [],
  REJECTED: [],
};

async function generateUniqueCode(tx: DbLike, fullName: string): Promise<string> {
  const letters = fullName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'ODA';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix = String(randomInt(10, 999));
    const candidate = `${letters}${suffix}`;
    const existing = await tx.referralProfile.findUnique({ where: { code: candidate }, select: { id: true } });
    if (!existing) return candidate;
  }
  return `ODA${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

/** Transitions PENDING commissions whose 7-day refund/dispute window has elapsed to AVAILABLE. */
export async function matureEligibleCommissions(db: DbLike, referralProfileId?: string) {
  const now = new Date();
  const result = await db.commission.updateMany({
    where: {
      status: 'PENDING',
      maturesAt: { lte: now },
      ...(referralProfileId ? { referralProfileId } : {}),
    },
    data: { status: 'AVAILABLE' },
  });
  return { maturedCount: result.count };
}

/** Computes exact PENDING, AVAILABLE, and PAID balances from Commission & PayoutRequest tables. */
export async function computeBalances(db: DbLike, referralProfileId: string) {
  const [commissions, payouts] = await Promise.all([
    db.commission.groupBy({
      by: ['status'],
      where: { referralProfileId },
      _sum: { amountTzs: true },
    }),
    db.payoutRequest.groupBy({
      by: ['status'],
      where: { referralProfileId },
      _sum: { amountTzs: true },
    }),
  ]);

  const sumCommission = (statuses: string[]) =>
    commissions
      .filter(row => statuses.includes(row.status))
      .reduce((total, row) => total + (row._sum.amountTzs ?? 0), 0);

  const sumPayout = (statuses: string[]) =>
    payouts
      .filter(row => statuses.includes(row.status))
      .reduce((total, row) => total + (row._sum.amountTzs ?? 0), 0);

  const pendingTzs = sumCommission(['PENDING']);
  const maturedTzs = sumCommission(['AVAILABLE', 'PAID']);
  const lockedOrPaidTzs = sumPayout(['REQUESTED', 'APPROVED', 'PAID']);
  const paidTzs = sumPayout(['PAID']);
  const availableTzs = Math.max(0, maturedTzs - lockedOrPaidTzs);

  return { pendingTzs, availableTzs, paidTzs };
}

/**
 * Idempotent hook invoked when an order reaches DELIVERED.
 * Awards 5% of foodSubtotalTzs (EXCLUDING deliveryFeeTzs) on the customer's FIRST delivered order
 * as a PENDING commission maturing in 7 days.
 */
export async function awardFirstOrderCommission(
  tx: Prisma.TransactionClient,
  order: { id: string; customerId: string; foodSubtotalTzs: number },
) {
  const existingForOrder = await tx.commission.findUnique({
    where: { orderId: order.id },
  });
  if (existingForOrder) return existingForOrder;

  const attribution = await tx.referralAttribution.findUnique({
    where: { referredUserId: order.customerId },
    include: {
      referralProfile: {
        include: { user: { select: { id: true, isActive: true, role: true } } },
      },
    },
  });
  if (!attribution) return null;

  const { referralProfile } = attribution;
  if (!referralProfile.isApproved || !referralProfile.user.isActive || referralProfile.user.role !== 'REFERRAL_AGENT') {
    return null;
  }

  // Ensure this is strictly the customer's FIRST delivered order & no prior commission exists.
  const [otherDeliveredCount, priorCommissionCount] = await Promise.all([
    tx.order.count({
      where: { customerId: order.customerId, status: 'DELIVERED', id: { not: order.id } },
    }),
    tx.commission.count({
      where: { order: { customerId: order.customerId } },
    }),
  ]);
  if (otherDeliveredCount > 0 || priorCommissionCount > 0) return null;

  const amountTzs = Math.round((order.foodSubtotalTzs * COMMISSION_RATE_PERCENT) / 100);
  if (amountTzs <= 0) return null;

  return tx.commission.create({
    data: {
      referralProfileId: referralProfile.id,
      orderId: order.id,
      ratePercent: COMMISSION_RATE_PERCENT,
      baseAmountTzs: order.foodSubtotalTzs,
      amountTzs,
      status: 'PENDING',
      maturesAt: new Date(Date.now() + MATURITY_WINDOW_MS),
    },
  });
}

export function createReferralService(db: PrismaClient) {
  return {
    async apply(userId: string) {
      return db.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true, fullName: true, role: true, isActive: true },
        });
        if (!user || !user.isActive) {
          throw new HttpError(404, 'USER_NOT_FOUND', 'Mtumiaji hakupatikana.');
        }
        const existing = await tx.referralProfile.findUnique({ where: { userId } });
        if (existing) {
          return {
            applied: true,
            profile: {
              id: existing.id,
              code: existing.code,
              isApproved: existing.isApproved,
              link: existing.isApproved ? `oda.app/r/${existing.code}` : null,
              createdAt: existing.createdAt.toISOString(),
            },
          };
        }
        if (user.role !== 'CUSTOMER' && user.role !== 'REFERRAL_AGENT') {
          throw new HttpError(400, 'ROLE_NOT_ELIGIBLE', 'Akaunti za wateja pekee ndizo zinaweza kuomba kuwa wakala wa rufaa.');
        }
        if (user.role === 'CUSTOMER') {
          await tx.user.update({ where: { id: userId }, data: { role: 'REFERRAL_AGENT' } });
        }
        const code = await generateUniqueCode(tx, user.fullName);
        const created = await tx.referralProfile.create({
          data: { userId, code, isApproved: false },
        });
        return {
          applied: true,
          profile: {
            id: created.id,
            code: created.code,
            isApproved: created.isApproved,
            link: null,
            createdAt: created.createdAt.toISOString(),
          },
        };
      });
    },

    async me(userId: string) {
      const profile = await db.referralProfile.findUnique({ where: { userId } });
      if (!profile) {
        return {
          applied: false,
          profile: null,
          stats: { referredCount: 0, pendingTzs: 0, availableTzs: 0, paidTzs: 0 },
          commissions: [],
          payouts: [],
        };
      }

      await matureEligibleCommissions(db, profile.id);

      const [attributions, balances, commissions, payouts] = await Promise.all([
        db.referralAttribution.findMany({
          where: { referralProfileId: profile.id },
          orderBy: { createdAt: 'desc' },
          include: {
            referredUser: {
              select: {
                id: true,
                fullName: true,
                createdAt: true,
                customerOrders: { select: { id: true, status: true } },
              },
            },
          },
        }),
        computeBalances(db, profile.id),
        db.commission.findMany({
          where: { referralProfileId: profile.id },
          orderBy: { createdAt: 'desc' },
          include: { order: { select: { orderRef: true, customerId: true, foodSubtotalTzs: true, deliveryFeeTzs: true } } },
        }),
        db.payoutRequest.findMany({
          where: { referralProfileId: profile.id },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      const referrals = attributions.map(attr => {
        const orders = attr.referredUser.customerOrders;
        const deliveredCount = orders.filter(o => o.status === 'DELIVERED').length;
        const earned = commissions.filter(c => c.order.customerId === attr.referredUserId && c.status !== 'VOIDED').reduce((s, c) => s + c.amountTzs, 0);
        const firstName = attr.referredUser.fullName.trim().split(/\s+/)[0] || 'Mteja';
        return {
          id: attr.id,
          customerFirstName: firstName,
          signupDate: attr.createdAt.toISOString(),
          orderCount: orders.length,
          status: deliveredCount > 0 ? 'CONVERTED' : orders.length > 0 ? 'ACTIVE' : 'PENDING',
          commissionEarnedTzs: earned,
        };
      });

      return {
        applied: true,
        profile: {
          id: profile.id,
          code: profile.code,
          isApproved: profile.isApproved,
          link: profile.isApproved ? `oda.app/r/${profile.code}` : null,
          createdAt: profile.createdAt.toISOString(),
        },
        stats: {
          referredCount: attributions.length,
          activeCustomers: referrals.filter(r => r.status !== 'PENDING').length,
          completedOrders: referrals.filter(r => r.status === 'CONVERTED').length,
          ...balances,
        },
        referrals,
        commissions: commissions.map(c => ({
          id: c.id,
          orderRef: c.order.orderRef,
          foodSubtotalTzs: c.baseAmountTzs,
          ratePercent: Number(c.ratePercent),
          amountTzs: c.amountTzs,
          status: c.status,
          voidReason: c.voidReason,
          maturesAt: c.maturesAt.toISOString(),
          createdAt: c.createdAt.toISOString(),
        })),
        payouts: payouts.map(p => ({
          id: p.id,
          amountTzs: p.amountTzs,
          paymentNetwork: p.paymentNetwork,
          paymentPhone: p.paymentPhone,
          referenceNote: p.referenceNote,
          status: p.status,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
      };
    },

    async requestPayout(
      userId: string,
      input: { amountTzs: number; paymentNetwork: string; paymentPhone: string },
    ) {
      return db.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { payoutBlockedUntil: true },
        });
        if (user?.payoutBlockedUntil && user.payoutBlockedUntil.getTime() > Date.now()) {
          const hours = Math.max(1, Math.ceil((user.payoutBlockedUntil.getTime() - Date.now()) / 3_600_000));
          throw new HttpError(
            403,
            'PAYOUT_BLOCKED_AFTER_PIN_RESET',
            `Maombi ya malipo yamesitishwa kwa usalama baada ya kubadili PIN. Jaribu tena baada ya saa ${hours}.`,
          );
        }
        const profile = await tx.referralProfile.findUnique({ where: { userId } });
        if (!profile || !profile.isApproved) {
          throw new HttpError(403, 'AGENT_NOT_APPROVED', 'Akaunti ya wakala wa rufaa bado haijaidhinishwa.');
        }
        await matureEligibleCommissions(tx, profile.id);
        const balances = await computeBalances(tx, profile.id);
        if (input.amountTzs <= 0 || input.amountTzs > balances.availableTzs) {
          throw new HttpError(400, 'INSUFFICIENT_BALANCE', 'Kiasi ulichoomba kimezidi salio linalopatikana.');
        }
        const payout = await tx.payoutRequest.create({
          data: {
            referralProfileId: profile.id,
            amountTzs: input.amountTzs,
            paymentNetwork: input.paymentNetwork,
            paymentPhone: input.paymentPhone,
            status: 'REQUESTED',
          },
        });
        return {
          id: payout.id,
          amountTzs: payout.amountTzs,
          paymentNetwork: payout.paymentNetwork,
          paymentPhone: payout.paymentPhone,
          referenceNote: payout.referenceNote,
          status: payout.status,
          createdAt: payout.createdAt.toISOString(),
          updatedAt: payout.updatedAt.toISOString(),
        };
      });
    },

    async listAgents() {
      await matureEligibleCommissions(db);
      const profiles = await db.referralProfile.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, fullName: true, phone: true, email: true, role: true, isActive: true } },
          _count: { select: { attributions: true } },
        },
      });

      let totalPendingTzs = 0;
      let totalAvailableTzs = 0;
      let totalPaidTzs = 0;

      const agents = await Promise.all(profiles.map(async (profile) => {
        const balances = await computeBalances(db, profile.id);
        totalPendingTzs += balances.pendingTzs;
        totalAvailableTzs += balances.availableTzs;
        totalPaidTzs += balances.paidTzs;
        return {
          id: profile.id,
          code: profile.code,
          link: profile.isApproved ? `oda.app/r/${profile.code}` : null,
          isApproved: profile.isApproved,
          referredCount: profile._count.attributions,
          ...balances,
          user: profile.user,
          createdAt: profile.createdAt.toISOString(),
        };
      }));

      return {
        summary: {
          totalAgents: agents.length,
          approvedAgents: agents.filter(a => a.isApproved).length,
          pendingAgents: agents.filter(a => !a.isApproved).length,
          totalPendingTzs,
          totalAvailableTzs,
          totalPaidTzs,
        },
        agents,
      };
    },

    async setAgentApproval(profileId: string, approved: boolean, adminId: string) {
      const existing = await db.referralProfile.findUnique({
        where: { id: profileId },
        include: { user: { select: { id: true, fullName: true, role: true } } },
      });
      if (!existing) throw new HttpError(404, 'AGENT_NOT_FOUND', 'Wasifu wa wakala wa rufaa haukupatikana.');

      const updated = await db.$transaction(async (tx) => {
        if (approved && existing.user.role === 'CUSTOMER') {
          await tx.user.update({ where: { id: existing.user.id }, data: { role: 'REFERRAL_AGENT' } });
        }
        const code = existing.code || await generateUniqueCode(tx, existing.user.fullName);
        return tx.referralProfile.update({
          where: { id: profileId },
          data: {
            code,
            isApproved: approved,
            approvedById: approved ? adminId : null,
          },
          include: { user: { select: { id: true, fullName: true, phone: true, email: true, role: true } } },
        });
      });

      return {
        id: updated.id,
        code: updated.code,
        link: updated.isApproved ? `oda.app/r/${updated.code}` : null,
        isApproved: updated.isApproved,
        user: updated.user,
      };
    },

    async listPayouts() {
      const payouts = await db.payoutRequest.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          referralProfile: {
            select: {
              code: true,
              user: { select: { id: true, fullName: true, phone: true } },
            },
          },
        },
      });
      return payouts.map(p => ({
        id: p.id,
        amountTzs: p.amountTzs,
        paymentNetwork: p.paymentNetwork,
        paymentPhone: p.paymentPhone,
        referenceNote: p.referenceNote,
        status: p.status,
        agentCode: p.referralProfile.code,
        agent: p.referralProfile.user,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      }));
    },

    async updatePayoutStatus(
      payoutId: string,
      status: 'APPROVED' | 'PAID' | 'REJECTED',
      adminId: string,
      referenceNote?: string,
    ) {
      const existing = await db.payoutRequest.findUnique({ where: { id: payoutId } });
      if (!existing) throw new HttpError(404, 'PAYOUT_NOT_FOUND', 'Ombi la malipo halikupatikana.');
      const allowed = allowedPayoutTransitions[existing.status];
      if (!allowed.includes(status)) {
        throw new HttpError(400, 'INVALID_TRANSITION', 'Hali ya ombi la malipo hairuhusu mabadiliko haya.');
      }
      const updated = await db.payoutRequest.update({
        where: { id: payoutId },
        data: {
          status,
          processedById: adminId,
          ...(referenceNote !== undefined ? { referenceNote } : {}),
        },
      });
      return {
        id: updated.id,
        amountTzs: updated.amountTzs,
        paymentNetwork: updated.paymentNetwork,
        paymentPhone: updated.paymentPhone,
        referenceNote: updated.referenceNote,
        status: updated.status,
        updatedAt: updated.updatedAt.toISOString(),
      };
    },
  };
}
