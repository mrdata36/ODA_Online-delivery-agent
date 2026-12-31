import { randomInt, timingSafeEqual } from 'node:crypto';
import type { PrismaClient, Role } from '@prisma/client';
import { HttpError } from './http.js';

const TZ_PHONE_PATTERN = /(?:\+?255|0)[\s-]*[67](?:[\s-]*\d){8}/;

export function detectPhoneInText(text: string): string | null {
  const match = TZ_PHONE_PATTERN.exec(text);
  return match ? match[0] : null;
}

export function firstNameOnly(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first || 'Mteja';
}

export function generateHandoffCode(): string {
  return String(randomInt(1000, 10_000));
}

export function sameCode(expected: string | null | undefined, supplied: string): boolean {
  if (!expected) return false;
  const a = Buffer.from(expected.trim());
  const b = Buffer.from(supplied.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Checks free text for Tanzanian phone patterns (06/07/+255 + 8 digits).
 * When found, logs a LeakageAlert for Admin review and rejects the write.
 */
export async function assertNoPhoneLeakage(
  db: PrismaClient,
  params: { actorId: string; actorRole: Role; source: string; targetId?: string; text: string | undefined },
): Promise<void> {
  if (!params.text) return;
  const matched = detectPhoneInText(params.text);
  if (!matched) return;
  await db.leakageAlert.create({
    data: {
      actorId: params.actorId,
      actorRole: params.actorRole,
      source: params.source,
      targetId: params.targetId ?? null,
      snippet: params.text.slice(0, 200),
      matchedPattern: matched,
    },
  });
  throw new HttpError(
    400,
    'PHONE_LEAKAGE_BLOCKED',
    'Usiweke namba ya simu kwenye maelezo au jina la chakula.',
  );
}
