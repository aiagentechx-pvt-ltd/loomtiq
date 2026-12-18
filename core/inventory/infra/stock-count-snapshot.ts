import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { balance, stockKey } from './schema';

export interface CountScopeFilter {
  readonly locationIds: readonly string[];
  readonly itemIds: readonly string[];
}

/** Stock keys on the scope's places, limited to the scope's items when it names any. */
export function scopeWhere(scope: CountScopeFilter) {
  const places = inArray(stockKey.locationId, [...scope.locationIds]);
  if (scope.itemIds.length === 0) {
    return places;
  }
  return and(places, inArray(stockKey.itemId, [...scope.itemIds]));
}

/** For a query grouped by stock key: on-hand above zero, stripes summed. */
export function keysWithOnHand() {
  return sql`sum(${balance.qtyBase}) > 0`;
}

/**
 * The stock keys a count's snapshot takes: in the scope, on-hand above zero. One join, never
 * wider. The size check (`countStockToCount`) and the finish check read through it;
 * `findStockToCount` shares its `scopeWhere` and `keysWithOnHand` but adds its own lookups.
 */
export function snapshotEligibleKeys(tx: AppDatabase, scope: CountScopeFilter) {
  return tx
    .select({ stockKeyId: stockKey.id })
    .from(stockKey)
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .where(scopeWhere(scope))
    .groupBy(stockKey.id)
    .having(keysWithOnHand());
}
