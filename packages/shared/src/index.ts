import { z } from 'zod';

export const Role = z.enum(['SUPER_ADMIN', 'ADMIN', 'VENDOR', 'DELIVERY_AGENT', 'REFERRAL_AGENT', 'CUSTOMER']);
export const OrderStatus = z.enum(['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'PREPARING', 'READY', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED']);
export const PaymentMethod = z.enum(['CASH_ON_DELIVERY', 'MOBILE_MONEY']);
export const PaymentStatus = z.enum(['UNPAID', 'PENDING_CONFIRMATION', 'PAID', 'REFUNDED']);
export const CommissionStatus = z.enum(['PENDING', 'AVAILABLE', 'PAID', 'VOIDED']);
export const PayoutStatus = z.enum(['REQUESTED', 'APPROVED', 'PAID', 'REJECTED']);
export type Role = z.infer<typeof Role>;
export type OrderStatus = z.infer<typeof OrderStatus>;
export type PaymentMethod = z.infer<typeof PaymentMethod>;
export type PaymentStatus = z.infer<typeof PaymentStatus>;
export type CommissionStatus = z.infer<typeof CommissionStatus>;
export type PayoutStatus = z.infer<typeof PayoutStatus>;

export const ALLOWED_ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY'],
  READY: ['ASSIGNED'],
  ASSIGNED: ['PICKED_UP'],
  PICKED_UP: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  REJECTED: [],
  CANCELLED: [],
  DELIVERED: [],
};

export function normalizePhone(input: string): string {
  const digits = /^(?:\+255|255|0)?([1-9][0-9]{8})$/.exec(input.replace(/[\s-]/g, ''))?.[1];
  if (!digits) throw new Error('Enter a valid Tanzanian phone number');
  return `+255${digits}`;
}

const phone = z.string().max(64).transform((value, context) => {
  try {
    return normalizePhone(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Enter a valid Tanzanian phone number' });
    return z.NEVER;
  }
});
const email = z.string().trim().toLowerCase().email().max(254);
const bcryptInput = (value: string) => new TextEncoder().encode(value).length <= 72;
export const passwordSchema = z.string().min(8).max(72)
  .regex(/\p{L}/u, 'Include at least one letter')
  .regex(/[0-9]/, 'Include at least one digit')
  .refine(bcryptInput, 'Password must not exceed 72 UTF-8 bytes');

export const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone,
  email: email.optional(),
  password: passwordSchema,
  referralCode: z.string().trim().toUpperCase().min(1).max(40).optional(),
}).strict();

export const loginSchema = z.object({
  identifier: z.string().trim().max(254).transform((value) => {
    if (value.includes('@')) return value.toLowerCase();
    try {
      return normalizePhone(value);
    } catch {
      return value;
    }
  }),
  password: z.string().min(1).max(72).refine(bcryptInput, 'Password must not exceed 72 UTF-8 bytes'),
}).strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type SuccessResponse<T> = { success: true; data: T };
export type ErrorResponse = {
  success: false;
  error: { code: string; message: string; details: readonly unknown[] };
};
export type ApiResponse<T> = SuccessResponse<T> | ErrorResponse;
export type UserProfile = {
  id: string; fullName: string; phone: string; email: string | null;
  role: Role; isActive: boolean; createdAt: string; updatedAt: string;
};
export type AuthResponse = { user: UserProfile; accessToken: string };
export type HealthResponse = { status: 'ok' | 'unavailable'; db: 'up' | 'down'; uptime: number; timestamp: string };
