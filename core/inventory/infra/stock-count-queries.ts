import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { itemCopy, itemVariantCopy, location, balance, stockKey } from './schema';
import {
  stockCount,
  stockCountItem,
  stockCountLine,
  stockCountLocation,
} from './stock-count-schema';

export interface StockCountHeaderRow {
  readonly id: string;
  readonly number: string;
  readonly state: string;
  readonly blind: boolean;
  readonly version: number;
  readonly openedOn: string;
  readonly frozenAt: Date;
  readonly openedById: string;
  readonly openedByName: string;
  readonly note: string | null;
  readonly cancelReasonCode: string | null;
  readonly postedOn: string | null;
  readonly postedMovementIds: readonly string[];
}

export interface StockCountLineTotalsRow {
  readonly stockCountId: string;
  readonly lineCount: number;
  readonly countedLineCount: number;
}

export interface StockCountNamedPlaceRow {
  readonly stockCountId: string;
  readonly locationId: string;
  readonly locationCode: string;
}

export interface StockCountDetailLineRow {
  readonly countLineId: string;
  readonly lineNo: number;
  readonly placeId: string;
  readonly placeCode: string;
  readonly itemId: string;
  readonly itemCode: string;
  readonly itemName: string;
  readonly baseUnitId: string;
  readonly variantId: string | null;
  readonly variantCode: string | null;
  readonly variantLabel: string | null;
  readonly status: string;
  readonly statusReason: string | null;
  readonly expectedBase: string;
  readonly countedValue: string | null;
  readonly countedUnit: string | null;
  readonly countedBase: string | null;
  readonly countedById: string | null;
  readonly countedByName: string | null;
  readonly countedAt: Date | null;
  readonly reservedBase: string;
}

const headerColumns = {
  id: stockCount.id,
  number: stockCount.number,
  state: stockCount.state,
  blind: stockCount.blind,
  version: stockCount.version,
  openedOn: stockCount.openedOn,
  frozenAt: stockCount.frozenAt,
  openedById: stockCount.createdBy,
  openedByName: stockCount.openedByName,
  note: stockCount.note,
  cancelReasonCode: stockCount.cancelReasonCode,
  postedOn: stockCount.postedOn,
  postedMovementIds: stockCount.postedMovementIds,
};

/** Stock counts of the caller's scope, newest first, one row past the page for the cursor. */
export function pageStockCounts(
  tx: AppDatabase,
  filter: { state: string | undefined; afterId: string | undefined; limit: number },
): Promise<StockCountHeaderRow[]> {
  return tx
    .select(headerColumns)
    .from(stockCount)
    .where(
      and(
        filter.state ? eq(stockCount.state, filter.state) : undefined,
        filter.afterId ? lt(stockCount.id, filter.afterId) : undefined,
      ),
    )
    .orderBy(desc(stockCount.id))
    .limit(filter.limit);
}

export async function findStockCountHeader(
  tx: AppDatabase,
  stockCountId: string,
): Promise<StockCountHeaderRow | null> {
  const rows = await tx
    .select(headerColumns)
    .from(stockCount)
    .where(eq(stockCount.id, stockCountId))
    .limit(1);
  return rows[0] ?? null;
}

/** Line and counted counts per count, from one grouped query. */
export async function lineTotalsByCount(
  tx: AppDatabase,
  stockCountIds: readonly string[],
): Promise<Map<string, StockCountLineTotalsRow>> {
  if (stockCountIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      stockCountId: stockCountLine.stockCountId,
      lineCount: sql<number>`count(*)::int`.mapWith(Number),
      countedLineCount:
        sql<number>`count(*) filter (where ${stockCountLine.countedBase} is not null)::int`.mapWith(
          Number,
        ),
    })
    .from(stockCountLine)
    .where(inArray(stockCountLine.stockCountId, [...stockCountIds]))
    .groupBy(stockCountLine.stockCountId);
  return new Map(rows.map((row) => [row.stockCountId, row]));
}

/** Items named on the count; absent rows mean every item on the places. */
export async function itemCountByCount(
  tx: AppDatabase,
  stockCountIds: readonly string[],
): Promise<Map<string, number>> {
  if (stockCountIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      stockCountId: stockCountItem.stockCountId,
      itemCount: sql<number>`count(*)::int`.mapWith(Number),
    })
    .from(stockCountItem)
    .where(inArray(stockCountItem.stockCountId, [...stockCountIds]))
    .groupBy(stockCountItem.stockCountId);
  return new Map(rows.map((row) => [row.stockCountId, row.itemCount]));
}

/** Named scope places per count, in code order. */
export function namedPlacesByCount(
  tx: AppDatabase,
  stockCountIds: readonly string[],
): Promise<StockCountNamedPlaceRow[]> {
  if (stockCountIds.length === 0) {
    return Promise.resolve([]);
  }
  return tx
    .select({
      stockCountId: stockCountLocation.stockCountId,
      locationId: location.id,
      locationCode: location.code,
    })
    .from(stockCountLocation)
    .innerJoin(
      location,
      and(
        eq(location.tenantId, stockCountLocation.tenantId),
        eq(location.id, stockCountLocation.locationId),
      ),
    )
    .where(
      and(
        inArray(stockCountLocation.stockCountId, [...stockCountIds]),
        eq(stockCountLocation.named, true),
      ),
    )
    .orderBy(asc(stockCountLocation.stockCountId), asc(location.code));
}

/** Every line of one count with place, item, variant, balance hold and counted fields. */
/* eslint-disable max-lines-per-function -- one grouped read for every line size (R23). */
export function loadStockCountLines(
  tx: AppDatabase,
  stockCountId: string,
): Promise<StockCountDetailLineRow[]> {
  return tx
    .select({
      countLineId: stockCountLine.id,
      lineNo: stockCountLine.lineNo,
      placeId: location.id,
      placeCode: location.code,
      itemId: itemCopy.id,
      itemCode: itemCopy.code,
      itemName: itemCopy.name,
      baseUnitId: itemCopy.baseUnitId,
      variantId: stockKey.variantId,
      variantCode: itemVariantCopy.code,
      variantLabel: itemVariantCopy.label,
      status: stockKey.status,
      statusReason: stockKey.statusReason,
      expectedBase: stockCountLine.expectedBase,
      countedValue: stockCountLine.countedValue,
      countedUnit: stockCountLine.countedUnit,
      countedBase: stockCountLine.countedBase,
      countedById: stockCountLine.countedById,
      countedByName: stockCountLine.countedByName,
      countedAt: stockCountLine.countedAt,
      reservedBase: sql<string>`coalesce(sum(${balance.reservedBase}), 0)::text`.mapWith(String),
    })
    .from(stockCountLine)
    .innerJoin(
      stockKey,
      and(
        eq(stockKey.tenantId, stockCountLine.tenantId),
        eq(stockKey.id, stockCountLine.stockKeyId),
      ),
    )
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .leftJoin(
      itemVariantCopy,
      and(
        eq(itemVariantCopy.tenantId, stockKey.tenantId),
        eq(itemVariantCopy.id, stockKey.variantId),
      ),
    )
    .leftJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .where(eq(stockCountLine.stockCountId, stockCountId))
    .groupBy(
      stockCountLine.id,
      stockCountLine.lineNo,
      location.id,
      location.code,
      itemCopy.id,
      itemCopy.code,
      itemCopy.name,
      itemCopy.baseUnitId,
      stockKey.variantId,
      itemVariantCopy.code,
      itemVariantCopy.label,
      stockKey.status,
      stockKey.statusReason,
      stockCountLine.expectedBase,
      stockCountLine.countedValue,
      stockCountLine.countedUnit,
      stockCountLine.countedBase,
      stockCountLine.countedById,
      stockCountLine.countedByName,
      stockCountLine.countedAt,
    )
    .orderBy(asc(stockCountLine.lineNo));
}
/* eslint-enable max-lines-per-function */
