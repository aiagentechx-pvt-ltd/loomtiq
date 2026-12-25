import { and, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { AWAITING_QC } from '../domain/receipt-status';
import { putAwayPlaceTypes } from './put-away-queue-queries';
import { balance, location, stockKey } from './schema';

/** Where stock counts as stock of the warehouse: any physical place outside production. */
export const stockLinePlaceTypes = physicalLocationTypes.filter((type) => type !== 'production');

const isBalanceOfKey = and(
  eq(balance.tenantId, stockKey.tenantId),
  eq(balance.stockKeyId, stockKey.id),
);

const isPlaceOfKey = and(
  eq(location.tenantId, stockKey.tenantId),
  eq(location.id, stockKey.locationId),
);

const onQualityHold = eq(stockKey.status, 'quality_hold');

/** Blocked, damaged or held by quality. Stock that waits for inspection is pending, not held. */
const isHeld = or(
  inArray(stockKey.status, ['blocked', 'damaged']),
  and(onQualityHold, or(isNull(stockKey.statusReason), ne(stockKey.statusReason, AWAITING_QC))),
);

export const awaitsInspection = and(onQualityHold, eq(stockKey.statusReason, AWAITING_QC));

const awaitsPutAway = and(
  eq(stockKey.status, 'available'),
  inArray(location.locationType, [...putAwayPlaceTypes]),
);

const countWhere = (condition: SQL | undefined) =>
  sql<number>`(count(*) filter (where ${condition}))::int`.mapWith(Number);

/** What the branch has in stock of each item, at the same places as its stock lines. */
export async function sumStockByItem(tx: AppDatabase, branchId: string) {
  return tx
    .select({ itemId: stockKey.itemId, onHand: sql<string>`sum(${balance.qtyBase})::text` })
    .from(stockKey)
    .innerJoin(balance, isBalanceOfKey)
    .innerJoin(location, isPlaceOfKey)
    .where(
      and(eq(stockKey.branchId, branchId), inArray(location.locationType, stockLinePlaceTypes)),
    )
    .groupBy(stockKey.itemId)
    .having(sql`sum(${balance.qtyBase}) > 0`);
}

/** One row per stock key of the branch with on-hand above zero, outside production. */
function stockLines(tx: AppDatabase, branchId: string) {
  return tx
    .select({
      packageId: sql<string>`coalesce(${stockKey.handlingUnitId}, ${stockKey.id})`.as('package_id'),
      isHeld: sql<boolean>`${isHeld}`.as('is_held'),
      awaitsInspection: sql<boolean>`${awaitsInspection}`.as('awaits_inspection'),
      awaitsPutAway: sql<boolean>`${awaitsPutAway}`.as('awaits_put_away'),
    })
    .from(stockKey)
    .innerJoin(balance, isBalanceOfKey)
    .innerJoin(location, isPlaceOfKey)
    .where(
      and(eq(stockKey.branchId, branchId), inArray(location.locationType, stockLinePlaceTypes)),
    )
    .groupBy(stockKey.id, location.locationType)
    .having(sql`sum(${balance.qtyBase}) > 0`)
    .as('stock_line');
}

/**
 * Counts the branch's stock lines, and its packages: a handling unit that holds stock itself, or
 * a line outside any unit. The joins are by primary key and only grouped rows are counted, so it
 * stays linear when the planner misjudges the rows (#531).
 */
export async function countStockMeasures(tx: AppDatabase, branchId: string) {
  const line = stockLines(tx, branchId);
  const stockPackage = tx
    .select({
      lineCount: sql<number>`count(*)`.as('line_count'),
      heldLineCount: sql<number>`count(*) filter (where ${line.isHeld})`.as('held_line_count'),
      awaitsInspection: sql<boolean>`bool_or(${line.awaitsInspection})`.as('awaits_inspection'),
      awaitsPutAway: sql<boolean>`bool_and(${line.awaitsPutAway})`.as('awaits_put_away'),
    })
    .from(line)
    .groupBy(line.packageId)
    .as('stock_package');
  const total = (column: SQL.Aliased<number>) =>
    sql<number>`coalesce(sum(${column}), 0)::int`.mapWith(Number);
  const [counts] = await tx
    .select({
      stockLines: total(stockPackage.lineCount),
      heldStockLines: total(stockPackage.heldLineCount),
      packagesInInspection: countWhere(sql`${stockPackage.awaitsInspection}`),
      packagesAwaitingPutAway: countWhere(sql`${stockPackage.awaitsPutAway}`),
    })
    .from(stockPackage);
  if (counts === undefined) {
    throw new Error(`The stock measures of branch ${branchId} returned no row.`);
  }
  return counts;
}
