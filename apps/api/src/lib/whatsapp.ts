import type { Logger } from 'pino';
import type { Env } from '../config/env.js';
import { HttpError } from './http.js';

async function sendMetaWhatsAppMessage(
  toPhone: string,
  payload: Record<string, unknown>,
  env: Env,
): Promise<void> {
  const to = toPhone.replace(/^\+/, '');
  const response = await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WHATSAPP_CLOUD_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      ...payload,
    }),
  });
  if (!response.ok) {
    throw new HttpError(502, 'OTP_DELIVERY_FAILED', 'Imeshindikana kutuma ujumbe wa WhatsApp.');
  }
}

/**
 * Delivers a verification code over WhatsApp.
 *
 * Uses Meta WhatsApp Cloud API when WHATSAPP_CLOUD_API_TOKEN and WHATSAPP_PHONE_NUMBER_ID
 * are configured. In production, missing credentials fail closed with 503 and NEVER log the OTP.
 * Non-production environments fall back to logging the code with `[DEV WHATSAPP OTP]`.
 */
export async function sendWhatsAppCode(params: { phone: string; code: string }, env: Env, logger: Logger): Promise<void> {
  if (env.WHATSAPP_CLOUD_API_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) {
    await sendMetaWhatsAppMessage(
      params.phone,
      {
        type: 'text',
        text: { body: `${params.code} ni namba yako ya uthibitisho ya ODA.` },
      },
      env,
    );
    return;
  }

  if (env.NODE_ENV === 'production') {
    throw new HttpError(
      503,
      'OTP_PROVIDER_NOT_CONFIGURED',
      'Huduma ya uthibitisho wa WhatsApp haipatikani kwa sasa. Tafadhali jaribu tena baadaye.',
    );
  }

  logger.warn(`[DEV WHATSAPP OTP] from ${env.WHATSAPP_SENDER_PHONE} to ${params.phone}: ${params.code} is your ODA verification code`);
}

/**
 * Best-effort security notification over WhatsApp (never throws; never logs secrets).
 */
export async function sendWhatsAppSecurityNotice(
  params: { phone: string; message: string },
  env: Env,
  logger: Logger,
): Promise<void> {
  if (!env.WHATSAPP_CLOUD_API_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    return;
  }
  try {
    await sendMetaWhatsAppMessage(
      params.phone,
      { type: 'text', text: { body: params.message } },
      env,
    );
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Failed to send WhatsApp security notice',
    );
  }
}
