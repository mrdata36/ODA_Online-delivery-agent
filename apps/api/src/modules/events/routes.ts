import { EventEmitter } from 'node:events';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import type { PrismaClient } from '@prisma/client';
import type { Env } from '../../config/env.js';

export type OrderEventPayload = {
  type:
    | 'order.created'
    | 'order.updated'
    | 'review.created'
    | 'menu.updated'
    | 'ticket.created'
    | 'announcement.created'
    | 'account.suspended'
    | 'account.restored'
    | 'notification.created';
  orderId?: string;
  orderRef?: string;
  status?: string;
  vendorId?: string;
  deliveryAgentId?: string | null;
  customerId?: string;
  targetUserId?: string;
  targetRole?: string;
  title?: string;
  message?: string;
  at: string;
};

const bus = new EventEmitter();
bus.setMaxListeners(200);

export function emitOrderEvent(payload: Omit<OrderEventPayload, 'at'>) {
  bus.emit('event', { ...payload, at: new Date().toISOString() } satisfies OrderEventPayload);
}

export function eventRoutes(_db: PrismaClient, env: Env) {
  const router = Router();

  router.get('/stream', (req, res) => {
    const authHeader = req.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const token = bearer || queryToken;
    if (!token) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Tafadhali ingia tena kwenye akaunti yako.' } });
      return;
    }

    let claims: { sub?: string; role?: string };
    try {
      claims = jwt.verify(token, env.JWT_SECRET) as { sub?: string; role?: string };
    } catch {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Tafadhali ingia tena kwenye akaunti yako.' } });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (data: unknown) => {
      res.write(`event: update\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent({ type: 'connected', role: claims.role, at: new Date().toISOString() });

    const onEvent = (payload: OrderEventPayload) => {
      if (payload.targetUserId && payload.targetUserId !== claims.sub) return;
      if (payload.targetRole && payload.targetRole !== 'ALL' && payload.targetRole !== claims.role) return;
      sendEvent(payload);
    };
    bus.on('event', onEvent);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      bus.off('event', onEvent);
    });
  });

  return router;
}
