import { describe, expect, it } from 'vitest';
import * as prisma from '@prisma/client';
import * as shared from '@oda/shared';
import { normalizePhone } from '../src/lib/phone.js';
import { parseEnv } from '../src/config/env.js';

describe('Tanzanian phone normalization', () => {
  it.each(['0712345678', '712345678', '+255712345678', '255712345678', ' +255 712-345-678 '])(
    'normalizes %s',
    (input) => expect(normalizePhone(input)).toBe('+255712345678'),
  );
  it.each(['', '0000000000', '+254712345678', '071234567', '07123456789', '0712hello', '++255712345678'])(
    'rejects %s',
    (input) => expect(() => normalizePhone(input)).toThrow('Enter a valid Tanzanian phone number'),
  );
});

const enumNames = ['Role', 'OrderStatus', 'PaymentMethod', 'PaymentStatus', 'CommissionStatus', 'PayoutStatus'] as const;

describe('shared enums', () => {
  it.each(enumNames)('matches generated Prisma %s', (name) => {
    expect(shared[name].options).toEqual(Object.values(prisma[name]));
  });
});

it('rejects an undersized JWT secret without echoing it', () => {
  expect(() => parseEnv({ DATABASE_URL: 'postgresql://localhost/oda', JWT_SECRET: 'short' }))
    .toThrow('JWT_SECRET must be at least 32 characters');
});
