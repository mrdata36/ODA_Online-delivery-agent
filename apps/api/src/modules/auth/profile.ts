import type { Prisma } from '@prisma/client';
import type { UserProfile } from '@oda/shared';

export const profileSelect = {
  id: true, fullName: true, phone: true, email: true, role: true,
  isActive: true, avatarUrl: true, payoutPinHash: true,
  payoutBlockedUntil: true, tokenVersion: true,
  createdAt: true, updatedAt: true,
} satisfies Prisma.UserSelect;

export type ExtendedUserProfile = UserProfile & {
  avatarUrl: string | null;
  hasPin: boolean;
  hasPayoutPin: boolean;
  payoutBlockedUntil: string | null;
};

export function toProfile(user: Prisma.UserGetPayload<{ select: typeof profileSelect }>): ExtendedUserProfile {
  const {
    id, fullName, phone, email, role, isActive,
    avatarUrl, payoutPinHash, payoutBlockedUntil,
    createdAt, updatedAt,
  } = user;
  const hasPin = Boolean(payoutPinHash);
  return {
    id,
    fullName,
    phone,
    email,
    role,
    isActive,
    avatarUrl: avatarUrl ?? null,
    hasPin,
    hasPayoutPin: hasPin,
    payoutBlockedUntil: payoutBlockedUntil ? payoutBlockedUntil.toISOString() : null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}
