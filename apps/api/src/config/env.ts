import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export function loadRootEnv(): void {
  config({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)) });
}

const duration = z.string().regex(/^[1-9]\d*[smhd]?$/, 'Use positive seconds or a duration such as 1h')
  .transform((value) => {
    const units: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
    const unit = units[value.slice(-1)];
    return unit ? Number(value.slice(0, -1)) * unit : Number(value);
  }).pipe(z.number().int().positive().safe());

const origins = z.string().transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
  .refine((values) => values.every((value) => {
    if (value === 'capacitor://localhost' || value === 'ionic://localhost') return true;
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
    } catch {
      return false;
    }
  }), 'Use comma-separated HTTP(S) origins without paths or trailing slashes');

const schema = z.object({
  DATABASE_URL: z.string().url().regex(/^postgres(?:ql)?:\/\//, 'Expected a PostgreSQL URL'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: duration.default('30d'),
  PIN_PEPPER: z.string().min(16, 'PIN_PEPPER must be at least 16 characters').optional(),
  PIN_RESET_PAYOUT_HOLD_HOURS: z.coerce.number().int().min(0).max(168).default(24),
  CORS_ORIGINS: origins.default(''),
  ALLOW_CAPACITOR_ORIGINS: z.preprocess(
    (value) => (value === 'false' || value === '0' ? false : value === 'true' || value === '1' ? true : value),
    z.boolean(),
  ).default(true),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  // Number of reverse-proxy hops to trust for X-Forwarded-For (0 = off, 1 = Render/Vercel-style single proxy).
  TRUST_PROXY: z.coerce.number().int().min(0).max(20).default(0),
  STORAGE_PROVIDER: z.enum(['local', 'cloudinary']).default('local'),
  CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
  CLOUDINARY_API_KEY: z.string().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().min(1).optional(),
  WHATSAPP_SENDER_PHONE: z.string().regex(/^\+\d{8,15}$/, 'Use E.164 format, e.g. +255618408568').default('+255618408568'),
  WHATSAPP_CLOUD_API_TOKEN: z.string().min(1).optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().min(1).optional(),
  WHATSAPP_API_VERSION: z.string().regex(/^v\d+\.\d+$/, 'Use Graph API version format, e.g. v21.0').default('v21.0'),
  WHATSAPP_OTP_TEMPLATE_NAME: z.string().min(1).default('oda_otp'),
  WHATSAPP_OTP_TEMPLATE_LANG: z.string().min(2).default('en'),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
}).superRefine((value, ctx) => {
  if (value.STORAGE_PROVIDER === 'cloudinary') {
    for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const) {
      if (!value[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when STORAGE_PROVIDER=cloudinary` });
    }
  }
  if (value.NODE_ENV === 'production' && (!value.PIN_PEPPER || value.PIN_PEPPER.length < 32)) {
    ctx.addIssue({
      code: 'custom',
      path: ['PIN_PEPPER'],
      message: 'PIN_PEPPER must be set to at least 32 characters in production',
    });
  }
});

export type Env = z.infer<typeof schema>;

export function parseEnv(input: NodeJS.ProcessEnv): Env {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${result.error.issues.map(({ path, message }) => `- ${path.join('.')}: ${message}`).join('\n')}`);
  }
  return result.data;
}
