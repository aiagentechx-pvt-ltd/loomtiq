import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { isNotReversed } from './lot-trace-queries';
import { movement, movementLine } from './schema';

/** Those of the stock keys that a movement took stock from, leaving out reversals and what they undid. */
export async function findStockKeysTakenFrom(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<Set<string>> {
  const rows = await tx
    .selectDistinct({ stockKeyId: movementLine.fromStockKeyId })
    .from(movementLine)
    .innerJoin(
      movement,
      and(
        eq(movement.tenantId, movementLine.tenantId),
        eq(movement.branchId, movementLine.branchId),
        eq(movement.id, movementLine.movementId),
      ),
    )
    .where(
      and(
        inArray(movementLine.fromStockKeyId, [...stockKeyIds]),
        isNull(movement.reversalOf),
        isNotReversed(tx),
      ),
    );
  return new Set(rows.map(({ stockKeyId }) => stockKeyId));
}
