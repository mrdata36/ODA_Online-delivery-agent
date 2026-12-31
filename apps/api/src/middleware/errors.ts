import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import type { Logger } from 'pino';
import { errorBody, HttpError } from '../lib/http.js';

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, 'NOT_FOUND', 'Taarifa unayoitafuta haipatikani.'));
};

function getPrismaCode(cause: unknown): string | null {
  if (cause instanceof Prisma.PrismaClientKnownRequestError) return cause.code;
  if (typeof cause === 'object' && cause !== null && 'code' in cause && typeof (cause as { code: unknown }).code === 'string') {
    const code = (cause as { code: string }).code;
    if (/^P\d{4}$/.test(code)) return code;
  }
  return null;
}

function mapPrismaError(cause: unknown): HttpError | null {
  const code = getPrismaCode(cause);
  if (code === 'P2002') {
    return new HttpError(409, 'CONFLICT', 'Taarifa hii tayari imesajiliwa.');
  }
  if (code === 'P2025') {
    return new HttpError(404, 'NOT_FOUND', 'Taarifa unayoitafuta haipatikani.');
  }
  if (code === 'P2003' || code === 'P2014' || cause instanceof Prisma.PrismaClientValidationError) {
    return new HttpError(400, 'VALIDATION_ERROR', 'Taarifa zilizotumwa si sahihi. Tafadhali hakiki kisha jaribu tena.');
  }
  if (
    code === 'P1001'
    || code === 'P1002'
    || code === 'P1017'
    || cause instanceof Prisma.PrismaClientInitializationError
    || cause instanceof Prisma.PrismaClientRustPanicError
  ) {
    return new HttpError(503, 'SERVICE_UNAVAILABLE', 'Huduma haipatikani kwa sasa. Tafadhali jaribu tena baadaye.');
  }
  return null;
}

export function handleErrors(logger: Logger): ErrorRequestHandler {
  return (cause: unknown, req, res, next) => {
    if (res.headersSent) return next(cause);
    const requestIdHeader = res.getHeader('X-Request-Id');
    const requestId = typeof requestIdHeader === 'string' && requestIdHeader.trim() ? requestIdHeader : undefined;

    let error: HttpError;
    if (cause instanceof HttpError) {
      error = cause;
    } else if (typeof cause === 'object' && cause !== null && 'type' in cause && cause.type === 'entity.parse.failed') {
      error = new HttpError(400, 'INVALID_JSON', 'Taarifa zilizotumwa si sahihi. Tafadhali hakiki kisha jaribu tena.');
    } else if (typeof cause === 'object' && cause !== null && 'type' in cause && cause.type === 'entity.too.large') {
      error = new HttpError(413, 'BODY_TOO_LARGE', 'Ukubwa wa taarifa umezidi kiwango kinachoruhusiwa.');
    } else if (typeof cause === 'object' && cause !== null && 'type' in cause
      && (cause.type === 'encoding.unsupported' || cause.type === 'charset.unsupported')) {
      error = new HttpError(415, 'UNSUPPORTED_ENCODING', 'Aina ya taarifa zilizotumwa hairuhusiwi.');
    } else {
      // Log safe structured error details (never log request bodies or auth headers).
      const safeErr = cause instanceof Error
        ? { name: cause.name, message: cause.message, code: (cause as { code?: string }).code }
        : String(cause);
      logger.error(
        { requestId, method: req.method, path: req.originalUrl, err: safeErr },
        'Unhandled request error',
      );
      const prismaMapped = mapPrismaError(cause);
      error = prismaMapped ?? new HttpError(
        500,
        'INTERNAL_ERROR',
        'Kumetokea hitilafu ya kiufundi. Tafadhali jaribu tena baadaye.',
        requestId ? [{ requestId }] : [],
      );
    }
    res.status(error.status).json(errorBody(error));
  };
}
