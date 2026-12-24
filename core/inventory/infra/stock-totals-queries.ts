import { and, eq, gt, inArray, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { balance, itemCopy, location, stockKey } from './schema';

export interface StockTotalsFilter {
  readonly branchId: string;
  /** Also gives the totals of zero whose balances changed after this instant. */
  readonly zeroTotalsChangedAfter?: Date;
}

/**
 * The branch's own on-hand stock per item and physical location, over every status, variant and
 * lot. A total of zero is left out unless asked for; one below zero is kept. One join by primary
 * key, so it stays linear when the planner misjudges the rows (#531): 10,000 totals took 0.07 s,
 * and 0.13 s without table statistics.
 */
export function sumStockByItemAndLocation(
  tx: AppDatabase,
  { branchId, zeroTotalsChangedAfter }: StockTotalsFilter,
) {
  const onHand = sql`sum(${balance.qtyBase})`;
  const lastChangedAt = sql<Date>`max(${balance.updatedAt})`.mapWith(balance.updatedAt);
  return tx
    .select({
      itemId: stockKey.itemId,
      itemCode: itemCopy.code,
      baseUnitId: itemCopy.baseUnitId,
      locationId: stockKey.locationId,
      locationCode: location.code,
      onHand: sql<string>`${onHand}::text`.mapWith(String),
      lastChangedAt,
    })
    .from(stockKey)
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .where(
      and(
        eq(stockKey.branchId, branchId),
        eq(stockKey.ownerKind, 'own'),
        inArray(location.locationType, [...physicalLocationTypes]),
      ),
    )
    .groupBy(
      stockKey.itemId,
      itemCopy.code,
      itemCopy.baseUnitId,
      stockKey.locationId,
      location.code,
    )
    .having(
      or(
        sql`${onHand} <> 0`,
        zeroTotalsChangedAfter ? gt(lastChangedAt, zeroTotalsChangedAfter) : undefined,
      ),
    );
}
