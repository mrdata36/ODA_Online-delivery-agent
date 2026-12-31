import { z } from 'zod';
import { normalizePhone } from '@oda/shared';

export { loginSchema, registerSchema } from '@oda/shared';

const phone = z.string().max(64).transform((value, context) => {
  try {
    return normalizePhone(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Enter a valid Tanzanian phone number' });
    return z.NEVER;
  }
});

export const otpRequestSchema = z.object({ phone }).strict();

export const otpVerifySchema = z.object({
  phone,
  code: z.string().regex(/^\d{4}$/, 'Code must be 4 digits'),
  referralCode: z.string().trim().toUpperCase().min(1).max(40).optional(),
}).strict();

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
}).strict().refine((value) => value.fullName !== undefined || value.email !== undefined, 'Nothing to update');

export const googleAuthSchema = z.object({
  idToken: z.string().min(1).max(4096),
  referralCode: z.string().trim().toUpperCase().min(1).max(40).optional(),
}).strict();

export type OtpRequestInput = z.infer<typeof otpRequestSchema>;
export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type GoogleAuthInput = z.infer<typeof googleAuthSchema>;
