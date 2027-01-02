import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { OAuth2Client } from 'google-auth-library';
import { pino, type Logger } from 'pino';
import type { AuthResponse, LoginInput, RegisterInput, UserProfile } from '@oda/shared';
import type { Env } from '../../config/env.js';
import { HttpError } from '../../lib/http.js';
import { issueToken } from '../../lib/jwt.js';
import { comparePassword, hashPassword } from '../../lib/password.js';
import { sendWhatsAppCode } from '../../lib/whatsapp.js';
import { profileSelect, toProfile } from './profile.js';
import type { GoogleAuthInput, OtpVerifyInput, UpdateProfileInput } from './schemas.js';

const OTP_TTL_MS = 5 * 60_000;
const OTP_RESEND_SECONDS = 30;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_HOUR = 5;
const otpInvalid = () => new HttpError(400, 'OTP_INVALID', 'Namba ya uthibitisho si sahihi au imeisha muda.');

const invalidReferral = () => new HttpError(400, 'INVALID_REFERRAL', 'Namba ya rufaa si sahihi au haijaidhinishwa.');

type ReferralOwner = { id: string; userId: string; phone: string; email: string | null };

export function createAuthService(db: PrismaClient, env: Env, dummyHash: string, logger: Logger = pino({ level: env.LOG_LEVEL })) {
  const hashCode = (phone: string, code: string) => createHmac('sha256', env.JWT_SECRET).update(`otp:${phone}:${code}`).digest('hex');
  const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  return {
    async requestOtp(phone: string) {
      const now = new Date();
      const latest = await db.otpCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
      if (latest && now.getTime() - latest.createdAt.getTime() < OTP_RESEND_SECONDS * 1000) {
        throw new HttpError(429, 'OTP_TOO_SOON', 'Subiri sekunde 30 kabla ya kuomba namba nyingine.');
      }
      const recent = await db.otpCode.count({ where: { phone, createdAt: { gt: new Date(now.getTime() - 3_600_000) } } });
      if (recent >= OTP_MAX_PER_HOUR) throw new HttpError(429, 'RATE_LIMITED', 'Umejaribu mara nyingi. Tafadhali subiri kidogo kisha jaribu tena.');
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const [, record] = await db.$transaction([
        db.otpCode.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: now } }),
        db.otpCode.create({ data: { phone, codeHash: hashCode(phone, code), expiresAt: new Date(now.getTime() + OTP_TTL_MS) } }),
      ]);
      try {
        await sendWhatsAppCode({ phone, code }, env, logger);
      } catch (error) {
        await db.otpCode.delete({ where: { id: record.id } });
        throw error;
      }
      const existing = await db.user.findUnique({ where: { phone }, select: { id: true } });
      return { expiresInSeconds: OTP_TTL_MS / 1000, resendInSeconds: OTP_RESEND_SECONDS, isNewUser: !existing };
    },
    async verifyOtp(input: OtpVerifyInput): Promise<AuthResponse & { isNewUser: boolean }> {
      const { phone, code, referralCode } = input;
      const otp = await db.otpCode.findFirst({ where: { phone, consumedAt: null }, orderBy: { createdAt: 'desc' } });
      if (!otp || otp.expiresAt.getTime() < Date.now()) throw otpInvalid();
      if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, 'OTP_LOCKED', 'Umejaribu mara nyingi. Omba namba mpya ya uthibitisho.');
      if (!sameHash(otp.codeHash, hashCode(phone, code))) {
        await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
        throw otpInvalid();
      }
      try {
        const result = await db.$transaction(async (tx) => {
          const claimed = await tx.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
          if (claimed.count !== 1) throw otpInvalid();
          const existing = await tx.user.findUnique({ where: { phone }, select: profileSelect });
          if (existing) {
            if (!existing.isActive) throw new HttpError(403, 'ACCOUNT_INACTIVE', 'Akaunti yako imesimamishwa kwa sasa.');
            return { user: existing, isNewUser: false };
          }
          let referral: ReferralOwner | undefined;
          if (referralCode !== undefined) {
            [referral] = await tx.$queryRaw<ReferralOwner[]>`
              SELECT p.id, p.user_id AS "userId", u.phone, u.email
              FROM referral_profiles p JOIN users u ON u.id = p.user_id
              WHERE p.code = ${referralCode} AND p.is_approved AND u.is_active
                AND u.role = 'REFERRAL_AGENT'
              FOR SHARE OF p, u`;
            if (!referral) throw invalidReferral();
            if (referral.phone === phone) throw new HttpError(400, 'SELF_REFERRAL', 'Huwezi kutumia namba yako mwenyewe ya rufaa.');
          }
          // Passwordless accounts still need a hash; it is random and never disclosed.
          const passwordHash = await hashPassword(randomBytes(32).toString('base64url'), env.BCRYPT_ROUNDS);
          const user = await tx.user.create({ data: { fullName: 'Mteja ODA', phone, passwordHash, role: 'CUSTOMER' }, select: profileSelect });
          if (referral) await tx.referralAttribution.create({ data: { referredUserId: user.id, referralProfileId: referral.id } });
          return { user, isNewUser: true };
        });
        return { user: toProfile(result.user), accessToken: issueToken(result.user, env, 'otp'), isNewUser: result.isNewUser };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new HttpError(409, 'ACCOUNT_EXISTS', 'Taarifa hii tayari imesajiliwa.');
        }
        throw error;
      }
    },
    async googleAuth(input: GoogleAuthInput): Promise<AuthResponse & { isNewUser: boolean }> {
      if (!env.GOOGLE_CLIENT_ID) {
        throw new HttpError(503, 'GOOGLE_NOT_CONFIGURED', 'Huduma ya kuingia na Google haipatikani kwa sasa.');
      }
      let payload;
      try {
        const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
        const ticket = await client.verifyIdToken({
          idToken: input.idToken,
          audience: env.GOOGLE_CLIENT_ID,
        });
        payload = ticket.getPayload();
      } catch {
        throw new HttpError(401, 'GOOGLE_TOKEN_INVALID', 'Uthibitisho wa Google haujafaulu. Tafadhali jaribu tena.');
      }
      if (!payload?.sub || !payload.email || payload.email_verified === false) {
        throw new HttpError(401, 'GOOGLE_TOKEN_INVALID', 'Barua pepe ya Google haijathibitishwa.');
      }
      const email = payload.email.trim().toLowerCase();
      const existing = await db.user.findUnique({ where: { email }, select: profileSelect });
      if (existing) {
        if (!existing.isActive) throw new HttpError(403, 'ACCOUNT_INACTIVE', 'Akaunti yako imesimamishwa kwa sasa.');
        return { user: toProfile(existing), accessToken: issueToken(existing, env, 'google'), isNewUser: false };
      }
      const fullName = payload.name?.trim().slice(0, 120) || email.split('@')[0]?.slice(0, 120) || 'Mteja ODA';
      const placeholderPhone = `google:${payload.sub}`;
      const passwordHash = await hashPassword(randomBytes(32).toString('base64url'), env.BCRYPT_ROUNDS);
      try {
        const user = await db.$transaction(async (tx) => {
          let referral: ReferralOwner | undefined;
          if (input.referralCode !== undefined) {
            [referral] = await tx.$queryRaw<ReferralOwner[]>`
              SELECT p.id, p.user_id AS "userId", u.phone, u.email
              FROM referral_profiles p JOIN users u ON u.id = p.user_id
              WHERE p.code = ${input.referralCode} AND p.is_approved AND u.is_active
                AND u.role = 'REFERRAL_AGENT'
              FOR SHARE OF p, u`;
            if (!referral) throw invalidReferral();
            if (referral.email === email) {
              throw new HttpError(400, 'SELF_REFERRAL', 'Huwezi kutumia namba yako mwenyewe ya rufaa.');
            }
          }
          const created = await tx.user.create({
            data: { fullName, phone: placeholderPhone, email, passwordHash, role: 'CUSTOMER' },
            select: profileSelect,
          });
          if (referral) {
            await tx.referralAttribution.create({
              data: { referredUserId: created.id, referralProfileId: referral.id },
            });
          }
          return created;
        });
        return { user: toProfile(user), accessToken: issueToken(user, env, 'google'), isNewUser: true };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new HttpError(409, 'ACCOUNT_EXISTS', 'Taarifa hii tayari imesajiliwa.');
        }
        throw error;
      }
    },
    async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfile> {
      try {
        const record = await db.user.update({ where: { id: userId }, data: input, select: profileSelect });
        return toProfile(record);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new HttpError(409, 'ACCOUNT_EXISTS', 'Taarifa hii tayari imesajiliwa.');
        }
        throw error;
      }
    },
    async register(input: RegisterInput): Promise<AuthResponse> {
      const { fullName, phone, email, password, referralCode } = input;
      const passwordHash = await hashPassword(password, env.BCRYPT_ROUNDS);
      try {
        const record = await db.$transaction(async (tx) => {
          let referral: ReferralOwner | undefined;
          if (referralCode !== undefined) {
            // Lock the approved profile and active owner through the registration commit.
            [referral] = await tx.$queryRaw<ReferralOwner[]>`
              SELECT p.id, p.user_id AS "userId", u.phone, u.email
              FROM referral_profiles p JOIN users u ON u.id = p.user_id
              WHERE p.code = ${referralCode} AND p.is_approved AND u.is_active
                AND u.role = 'REFERRAL_AGENT'
              FOR SHARE OF p, u`;
            if (!referral) throw invalidReferral();
            if (referral.phone === phone || (email !== undefined && referral.email === email)) {
              throw new HttpError(400, 'SELF_REFERRAL', 'Huwezi kutumia namba yako mwenyewe ya rufaa.');
            }
          }
          const user = await tx.user.create({
            data: { fullName, phone, email, passwordHash, role: 'CUSTOMER' },
            select: profileSelect,
          });
          if (referral) {
            if (referral.userId === user.id) {
              throw new HttpError(400, 'SELF_REFERRAL', 'Huwezi kutumia namba yako mwenyewe ya rufaa.');
            }
            await tx.referralAttribution.create({
              data: { referredUserId: user.id, referralProfileId: referral.id },
            });
          }
          return user;
        });
        return { user: toProfile(record), accessToken: issueToken(record, env, 'password') };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new HttpError(409, 'ACCOUNT_EXISTS', 'Taarifa hii tayari imesajiliwa.');
        }
        throw error;
      }
    },
    async login(input: LoginInput): Promise<AuthResponse> {
      const where = input.identifier.includes('@') ? { email: input.identifier } : { phone: input.identifier };
      const record = await db.user.findUnique({ where, select: { ...profileSelect, passwordHash: true } });
      const valid = await comparePassword(input.password, record?.passwordHash ?? dummyHash);
      if (!record || !valid) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Namba ya simu, barua pepe au nenosiri si sahihi.');
      if (!record.isActive) throw new HttpError(403, 'ACCOUNT_INACTIVE', 'Akaunti yako imesimamishwa kwa sasa.');
      return { user: toProfile(record), accessToken: issueToken(record, env, 'password') };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
