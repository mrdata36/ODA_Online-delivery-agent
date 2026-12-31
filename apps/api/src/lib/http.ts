import type { RequestHandler, Response } from 'express';
import type { ErrorResponse, SuccessResponse } from '@oda/shared';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: readonly unknown[] = [],
  ) {
    super(message);
  }
}

export function errorBody(error: HttpError): ErrorResponse {
  return { success: false, error: { code: error.code, message: error.message, details: error.details } };
}

export function send<T>(res: Response, data: T, status = 200): void {
  const body: SuccessResponse<T> = { success: true, data };
  res.status(status).json(body);
}

export function asyncHandler(handler: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}
