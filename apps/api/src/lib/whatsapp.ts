import type { Logger } from 'pino';
import type { Env } from '../config/env.js';
import { HttpError } from './http.js';

type MetaSendResult =
  | { ok: true }
  | {
    ok: false;
    status: number;
    metaCode?: number;
    metaSubcode?: number;
    metaMessage?: string;
    metaDetails?: string;
  };

interface MetaErrorPayload {
  error?: {
    code?: unknown;
    error_subcode?: unknown;
    message?: unknown;
    error_data?: {
      details?: unknown;
    };
  };
}

async function postMetaWhatsAppMessage(
  toPhone: string,
  payload: Record<string, unknown>,
  env: Env,
): Promise<MetaSendResult> {
  const to = toPhone.replace(/^\+/, '');
  try {
    const response = await fetch(
      `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_CLOUD_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          ...payload,
        }),
      },
    );
    if (response.ok) {
      return { ok: true };
    }

    const body = (await response.json().catch(() => null)) as MetaErrorPayload | null;
    const metaCode = typeof body?.error?.code === 'number' ? body.error.code : undefined;
    const metaSubcode = typeof body?.error?.error_subcode === 'number' ? body.error.error_subcode : undefined;
    const metaMessage = typeof body?.error?.message === 'string' ? body.error.message : undefined;
    const metaDetails = typeof body?.error?.error_data?.details === 'string'
      ? body.error.error_data.details.replace(/\d+/g, '[redacted]')
      : undefined;

    return {
      ok: false,
      status: response.status,
      metaCode,
      metaSubcode,
      metaMessage,
      metaDetails,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      metaMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

function isTemplateButtonMismatch(result: Extract<MetaSendResult, { ok: false }>): boolean {
  if (result.status !== 400) return false;
  if (
    result.metaCode === 132000
    || result.metaCode === 132018
    || result.metaCode === 132012
    || result.metaCode === 131009
  ) {
    return true;
  }
  return /\bbutton\b/i.test(result.metaMessage ?? '');
}

async function sendOtpTemplate(
  phone: string,
  code: string,
  lang: string,
  env: Env,
  logger: Logger,
): Promise<MetaSendResult> {
  const buildOtpTemplatePayload = (includeButton: boolean): Record<string, unknown> => ({
    type: 'template',
    template: {
      name: env.WHATSAPP_OTP_TEMPLATE_NAME,
      language: { code: lang },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        ...(includeButton
          ? [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }]
          : []),
      ],
    },
  });

  let result = await postMetaWhatsAppMessage(phone, buildOtpTemplatePayload(true), env);

  if (!result.ok && isTemplateButtonMismatch(result)) {
    logger.warn(
      {
        status: result.status,
        metaCode: result.metaCode,
        metaSubcode: result.metaSubcode,
        template: env.WHATSAPP_OTP_TEMPLATE_NAME,
        lang,
      },
      'WhatsApp OTP template rejected button parameter; retrying with body-only components',
    );
    result = await postMetaWhatsAppMessage(phone, buildOtpTemplatePayload(false), env);
  }

  return result;
}

/**
 * Delivers a verification code over WhatsApp.
 *
 * Uses Meta WhatsApp Cloud API Authentication template (default: `oda_otp`, lang `en`)
 * when WHATSAPP_CLOUD_API_TOKEN and WHATSAPP_PHONE_NUMBER_ID are configured.
 * In production, missing credentials fail closed with 503 and NEVER log the OTP.
 * Non-production environments fall back to logging the code with `[DEV WHATSAPP OTP]`.
 */
export async function sendWhatsAppCode(params: { phone: string; code: string }, env: Env, logger: Logger): Promise<void> {
  if (env.WHATSAPP_CLOUD_API_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) {
    let usedLang = env.WHATSAPP_OTP_TEMPLATE_LANG;
    let result = await sendOtpTemplate(params.phone, params.code, usedLang, env, logger);

    if (!result.ok && result.metaCode === 132001 && env.WHATSAPP_OTP_TEMPLATE_LANG === 'en') {
      logger.warn(
        {
          status: result.status,
          metaCode: result.metaCode,
          template: env.WHATSAPP_OTP_TEMPLATE_NAME,
          fromLang: usedLang,
          toLang: 'en_US',
        },
        'WhatsApp OTP template not found in en; retrying with en_US',
      );
      usedLang = 'en_US';
      result = await sendOtpTemplate(params.phone, params.code, usedLang, env, logger);
    }

    if (!result.ok) {
      logger.error(
        {
          status: result.status,
          metaCode: result.metaCode,
          metaSubcode: result.metaSubcode,
          metaMessage: result.metaMessage,
          metaDetails: result.metaDetails,
          template: env.WHATSAPP_OTP_TEMPLATE_NAME,
          lang: usedLang,
        },
        'Meta WhatsApp OTP delivery failed',
      );
      throw new HttpError(502, 'OTP_DELIVERY_FAILED', 'Imeshindikana kutuma ujumbe wa WhatsApp.');
    }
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
  const result = await postMetaWhatsAppMessage(
    params.phone,
    { type: 'text', text: { body: params.message } },
    env,
  );
  if (!result.ok) {
    logger.warn(
      {
        status: result.status,
        metaCode: result.metaCode,
        metaMessage: result.metaMessage,
      },
      'Failed to send WhatsApp security notice',
    );
  }
}
