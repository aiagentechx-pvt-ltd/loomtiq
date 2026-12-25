import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { isNotReversed } from './lot-trace-queries';
import { location, movement, movementLine, stockKey } from './schema';

const movementOfLine = and(
  eq(movement.tenantId, movementLine.tenantId),
  eq(movement.branchId, movementLine.branchId),
  eq(movement.id, movementLine.movementId),
);

/** Those of the stock keys that a movement took stock from, leaving out reversals and what they undid. */
export async function findStockKeysTakenFrom(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<Set<string>> {
  const rows = await tx
    .selectDistinct({ stockKeyId: movementLine.fromStockKeyId })
    .from(movementLine)
    .innerJoin(movement, movementOfLine)
    .where(
      and(
        inArray(movementLine.fromStockKeyId, [...stockKeyIds]),
        isNull(movement.reversalOf),
        isNotReversed(tx),
      ),
    );
  return new Set(rows.map(({ stockKeyId }) => stockKeyId));
}

/** Stock that was moved from one stock key to another. */
interface StockMove {
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
}

/**
 * The moves that brought stock from another real place, or in another status, onto these stock keys.
 * A move that was reversed is left out, but the reversal is a move itself: it brought the stock back
 * from where it lay. A receipt and a production report bring in stock from a virtual place, so they
 * are none.
 */
export function findMovesOnto(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<StockMove[]> {
  return tx
    .selectDistinct({
      fromStockKeyId: movementLine.fromStockKeyId,
      toStockKeyId: movementLine.toStockKeyId,
    })
    .from(movementLine)
    .innerJoin(movement, movementOfLine)
    .innerJoin(stockKey, eq(stockKey.id, movementLine.fromStockKeyId))
    .innerJoin(location, eq(location.id, stockKey.locationId))
    .where(
      and(
        inArray(movementLine.toStockKeyId, [...stockKeyIds]),
        inArray(location.locationType, [...physicalLocationTypes]),
        isNotReversed(tx),
      ),
    );
}
