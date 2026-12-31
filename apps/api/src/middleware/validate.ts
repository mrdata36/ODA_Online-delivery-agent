import type { RequestHandler } from 'express';
import type { z } from 'zod';
import { HttpError } from '../lib/http.js';

function translateIssueMessage(code: string, message: string): string {
  switch (code) {
    case 'unrecognized_keys':
      return 'Kuna taarifa isiyohitajika kwenye ombi hili.';
    case 'invalid_type':
      return 'Taarifa hii inahitajika au haina muundo sahihi.';
    case 'too_small':
      return 'Thamani hii ni ndogo au fupi sana.';
    case 'too_big':
      return 'Thamani hii ni kubwa au ndefu sana.';
    case 'invalid_enum_value':
      return 'Chaguo uliloweka haliruhusiwi.';
    case 'invalid_string':
      return /^Invalid\b|^Must\b|^String\b/i.test(message)
        ? 'Muundo wa taarifa hii si sahihi.'
        : message;
    default:
      // Preserve custom Swahili validation messages defined on route schemas.
      return /^Invalid\b|^Expected\b|^Required\b|^Unrecognized\b/i.test(message)
        ? 'Taarifa hii si sahihi.'
        : message;
  }
}

export function validate(schema: z.ZodTypeAny, source: 'body' | 'params' | 'query' = 'body'): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map(({ path, code, message }) => ({
        field: path.length > 0 ? path.join('.') : source,
        message: translateIssueMessage(code, message),
      }));
      return next(new HttpError(400, 'VALIDATION_ERROR', 'Taarifa zilizotumwa si sahihi. Tafadhali hakiki kisha jaribu tena.', details));
    }
    res.locals.validated = result.data;
    next();
  };
}
