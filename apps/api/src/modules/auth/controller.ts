import type { RequestHandler } from 'express';
import type { LoginInput, RegisterInput } from '@oda/shared';
import type { GoogleAuthInput, OtpRequestInput, OtpVerifyInput, UpdateProfileInput } from './schemas.js';
import { asyncHandler, HttpError, send } from '../../lib/http.js';
import type { AuthService } from './service.js';

export function authController(service: AuthService) {
  return {
    register: asyncHandler(async (_req, res) => {
      send(res, await service.register(res.locals.validated as RegisterInput), 201);
    }),
    login: asyncHandler(async (_req, res) => {
      send(res, await service.login(res.locals.validated as LoginInput));
    }),
    otpRequest: asyncHandler(async (_req, res) => {
      send(res, await service.requestOtp((res.locals.validated as OtpRequestInput).phone));
    }),
    otpVerify: asyncHandler(async (_req, res) => {
      send(res, await service.verifyOtp(res.locals.validated as OtpVerifyInput));
    }),
    google: asyncHandler(async (_req, res) => {
      send(res, await service.googleAuth(res.locals.validated as GoogleAuthInput));
    }),
    updateMe: asyncHandler(async (req, res) => {
      if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
      send(res, await service.updateProfile(req.user.id, res.locals.validated as UpdateProfileInput));
    }),
    me: ((req, res) => {
      if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', 'Tafadhali ingia tena kwenye akaunti yako.');
      send(res, { ...req.user, authMethod: req.authMethod ?? null });
    }) satisfies RequestHandler,
  };
}
