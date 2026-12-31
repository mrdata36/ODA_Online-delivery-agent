import type { Role } from '@oda/shared';

export function assertReferralAgent(user: { role: Role }): void {
  if (user.role !== 'REFERRAL_AGENT') throw new Error('Referral profiles require a REFERRAL_AGENT owner');
}
