import { and, eq, exists, inArray, notExists, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { location, stockKey } from './schema';
import { stockCount, stockCountItem, stockCountLocation } from './stock-count-schema';

export interface FrozenStockKey {
  readonly stockKeyId: string;
  readonly countNumber: string;
  readonly placeCode: string;
}

/** A count with no item row freezes every item; otherwise only a listed item. */
function countCoversItem(tx: AppDatabase) {
  return or(
    notExists(
      tx
        .select({ stockCountId: stockCountItem.stockCountId })
        .from(stockCountItem)
        .where(
          and(
            eq(stockCountItem.tenantId, stockCount.tenantId),
            eq(stockCountItem.stockCountId, stockCount.id),
          ),
        ),
    ),
    exists(
      tx
        .select({ stockCountId: stockCountItem.stockCountId })
        .from(stockCountItem)
        .where(
          and(
            eq(stockCountItem.tenantId, stockCount.tenantId),
            eq(stockCountItem.stockCountId, stockCount.id),
            eq(stockCountItem.itemId, stockKey.itemId),
          ),
        ),
    ),
  );
}

/**
 * One statement: keys on a freezing place, with the count number and place code.
 * A count with no item row freezes every item; otherwise only a listed item.
 */
export async function findFreezingCountsOfStockKeys(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<FrozenStockKey[]> {
  if (stockKeyIds.length === 0) {
    return [];
  }
  return tx
    .select({
      stockKeyId: stockKey.id,
      countNumber: stockCount.number,
      placeCode: location.code,
    })
    .from(stockKey)
    .innerJoin(
      stockCountLocation,
      and(
        eq(stockCountLocation.tenantId, stockKey.tenantId),
        eq(stockCountLocation.locationId, stockKey.locationId),
        eq(stockCountLocation.freezing, true),
      ),
    )
    .innerJoin(
      stockCount,
      and(
        eq(stockCount.tenantId, stockCountLocation.tenantId),
        eq(stockCount.id, stockCountLocation.stockCountId),
      ),
    )
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .where(and(inArray(stockKey.id, [...stockKeyIds]), countCoversItem(tx)));
}
