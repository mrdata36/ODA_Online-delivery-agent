import type { PrismaClient } from '@prisma/client';

export async function generateOrderRef(db: Pick<PrismaClient, '$queryRaw'>): Promise<string> {
  const [row] = await db.$queryRaw<{ n: bigint }[]>`SELECT nextval('order_ref_seq') AS n`;
  if (!row) throw new Error('Order reference sequence returned no value');
  return `ODA-${row.n}`;
}
