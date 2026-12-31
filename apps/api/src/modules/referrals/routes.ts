import { json, Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { normalizePhone } from '@oda/shared';
import type { Env } from '../../config/env.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { createReferralService, matureEligibleCommissions } from './service.js';

const payoutRequestSchema = z.object({
  amountTzs: z.coerce.number().int().positive().max(50_000_000),
  paymentNetwork: z.enum(['M-Pesa', 'Airtel Money', 'Mixx by Yas']),
  paymentPhone: z.string().max(64).transform((value, context) => {
    try {
      return normalizePhone(value);
    } catch {
      context.addIssue({ code: 'custom', message: 'Ingiza namba sahihi ya simu ya malipo ya Tanzania.' });
      return z.NEVER;
    }
  }),
}).strict();

const approveAgentSchema = z.object({
  isApproved: z.boolean(),
}).strict();

const updatePayoutSchema = z.object({
  status: z.enum(['APPROVED', 'PAID', 'REJECTED']),
  referenceNote: z.string().trim().max(240).optional(),
}).strict();

export function referralRoutes(db: PrismaClient, env: Env) {
  const router = Router();
  const service = createReferralService(db);
  const parseJson = json({ limit: '16kb', inflate: false });

  router.use(requireAuth(db, env));

  router.post('/apply', asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    send(res, await service.apply(req.user.id), 201);
  }));

  router.get('/me', asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    send(res, await service.me(req.user.id));
  }));

  router.post('/payouts', parseJson, validate(payoutRequestSchema), asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const body = res.locals.validated as z.infer<typeof payoutRequestSchema>;
    send(res, await service.requestPayout(req.user.id, body), 201);
  }));

  return router;
}

export function adminReferralRoutes(db: PrismaClient, env: Env) {
  const router = Router();
  const service = createReferralService(db);
  const parseJson = json({ limit: '16kb', inflate: false });

  router.use(requireAuth(db, env), requireRole('ADMIN', 'SUPER_ADMIN'));

  router.get('/agents', asyncHandler(async (_req, res) => {
    send(res, await service.listAgents());
  }));

  router.patch('/agents/:id/approve', parseJson, validate(approveAgentSchema), asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const { isApproved } = res.locals.validated as z.infer<typeof approveAgentSchema>;
    send(res, await service.setAgentApproval(String(req.params.id), isApproved, req.user.id));
  }));

  router.get('/payouts', asyncHandler(async (_req, res) => {
    send(res, await service.listPayouts());
  }));

  router.patch('/payouts/:id', parseJson, validate(updatePayoutSchema), asyncHandler(async (req, res) => {
    if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
    const body = res.locals.validated as z.infer<typeof updatePayoutSchema>;
    send(res, await service.updatePayoutStatus(String(req.params.id), body.status, req.user.id, body.referenceNote));
  }));

  router.post('/mature', asyncHandler(async (_req, res) => {
    send(res, await matureEligibleCommissions(db));
  }));

  return router;
}
