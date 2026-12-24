import { and, asc, between, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { DateWindow } from '@loomtiq/periods';
import {
  findItemCopies,
  findItemVariantCopies,
  type ItemCopyRecord,
  type ItemVariantCopyRecord,
} from './item-copy-repository';
import { findLocations, type LocationRecord } from './location-repository';
import { balance, location } from './schema';
import { findStockKeys, type StockKeyRecord } from './stock-key-repository';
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
  readonly finishedAt: Date | null;
  readonly postedOn: string | null;
  readonly postedMovementIds: readonly string[];
}

export interface StockCountLineTotalsRow {
  readonly stockCountId: string;
  readonly lineCount: number;
  readonly countedLineCount: number;
  /** Counted lines whose quantity differs from the expected one, however either is written. */
  readonly varianceLineCount: number;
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
  finishedAt: stockCount.finishedAt,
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

/** The branch's counts posted on a business date of one of the windows, both ends included. */
export function findPostedCounts(
  tx: AppDatabase,
  filter: {
    readonly branchId: string;
    readonly windows: readonly DateWindow[];
  },
) {
  return tx
    .select({ id: stockCount.id, postedOn: stockCount.postedOn })
    .from(stockCount)
    .where(
      and(
        eq(stockCount.branchId, filter.branchId),
        eq(stockCount.state, 'posted'),
        or(...filter.windows.map(({ from, to }) => between(stockCount.postedOn, from, to))),
      ),
    );
}

/** Line, counted and variance counts per count, from one grouped query. */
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
      varianceLineCount:
        sql<number>`count(*) filter (where ${stockCountLine.countedBase} <> ${stockCountLine.expectedBase})::int`.mapWith(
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

interface StockCountLineRecord {
  readonly id: string;
  readonly lineNo: number;
  readonly stockKeyId: string;
  readonly expectedBase: string;
  readonly countedValue: string | null;
  readonly countedUnit: string | null;
  readonly countedBase: string | null;
  readonly countedById: string | null;
  readonly countedByName: string | null;
  readonly countedAt: Date | null;
}

interface StockCountLineLookups {
  readonly keys: ReadonlyMap<string, StockKeyRecord>;
  readonly places: ReadonlyMap<string, LocationRecord>;
  readonly items: ReadonlyMap<string, ItemCopyRecord>;
  readonly variants: ReadonlyMap<string, ItemVariantCopyRecord>;
  readonly reservedByKey: ReadonlyMap<string, string>;
}

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

function variantIdsOf(keys: readonly StockKeyRecord[]): string[] {
  return uniqueIds(keys.flatMap((key) => (key.variantId === null ? [] : [key.variantId])));
}

/** Lines of one count, ordered by line number, with only stock_count_line columns. */
function findStockCountLineRows(
  tx: AppDatabase,
  stockCountId: string,
): Promise<StockCountLineRecord[]> {
  return tx
    .select({
      id: stockCountLine.id,
      lineNo: stockCountLine.lineNo,
      stockKeyId: stockCountLine.stockKeyId,
      expectedBase: stockCountLine.expectedBase,
      countedValue: stockCountLine.countedValue,
      countedUnit: stockCountLine.countedUnit,
      countedBase: stockCountLine.countedBase,
      countedById: stockCountLine.countedById,
      countedByName: stockCountLine.countedByName,
      countedAt: stockCountLine.countedAt,
    })
    .from(stockCountLine)
    .where(eq(stockCountLine.stockCountId, stockCountId))
    .orderBy(asc(stockCountLine.lineNo));
}

/** Reserved base summed across stripes, keyed by stock key id. */
async function reservedBaseByStockKey(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (stockKeyIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      stockKeyId: balance.stockKeyId,
      reservedBase: sql<string>`sum(${balance.reservedBase})::text`.mapWith(String),
    })
    .from(balance)
    .where(inArray(balance.stockKeyId, [...stockKeyIds]))
    .groupBy(balance.stockKeyId);
  return new Map(rows.map((row) => [row.stockKeyId, row.reservedBase]));
}

async function loadStockCountLineLookups(
  tx: AppDatabase,
  lines: readonly StockCountLineRecord[],
): Promise<StockCountLineLookups> {
  const stockKeyIds = uniqueIds(lines.map((line) => line.stockKeyId));
  const keys = await findStockKeys(tx, stockKeyIds);
  const keyRecords = [...keys.values()];
  const places = await findLocations(tx, uniqueIds(keyRecords.map((key) => key.locationId)));
  const items = await findItemCopies(tx, uniqueIds(keyRecords.map((key) => key.itemId)));
  const variants = await findItemVariantCopies(tx, variantIdsOf(keyRecords));
  const reservedByKey = await reservedBaseByStockKey(tx, stockKeyIds);
  return { keys, places, items, variants, reservedByKey };
}

function detailLineOf(
  line: StockCountLineRecord,
  lookups: StockCountLineLookups,
): StockCountDetailLineRow | null {
  const key = lookups.keys.get(line.stockKeyId);
  if (!key) {
    return null;
  }
  const place = lookups.places.get(key.locationId);
  const item = lookups.items.get(key.itemId);
  if (!place || !item) {
    return null;
  }
  const variant = key.variantId === null ? undefined : lookups.variants.get(key.variantId);
  return {
    countLineId: line.id,
    lineNo: line.lineNo,
    placeId: place.id,
    placeCode: place.code,
    itemId: item.id,
    itemCode: item.code,
    itemName: item.name,
    baseUnitId: item.baseUnitId,
    variantId: key.variantId,
    variantCode: variant?.code ?? null,
    variantLabel: variant?.label ?? null,
    status: key.status,
    statusReason: key.statusReason,
    expectedBase: line.expectedBase,
    countedValue: line.countedValue,
    countedUnit: line.countedUnit,
    countedBase: line.countedBase,
    countedById: line.countedById,
    countedByName: line.countedByName,
    countedAt: line.countedAt,
    reservedBase: lookups.reservedByKey.get(line.stockKeyId) ?? '0',
  };
}

function assembleStockCountLines(
  lines: readonly StockCountLineRecord[],
  lookups: StockCountLineLookups,
): StockCountDetailLineRow[] {
  const assembled: StockCountDetailLineRow[] = [];
  for (const line of lines) {
    const row = detailLineOf(line, lookups);
    if (row !== null) {
      assembled.push(row);
    }
  }
  return assembled;
}

/** Every line of one count with place, item, variant, balance hold and counted fields. */
export async function loadStockCountLines(
  tx: AppDatabase,
  stockCountId: string,
): Promise<StockCountDetailLineRow[]> {
  const lines = await findStockCountLineRows(tx, stockCountId);
  if (lines.length === 0) {
    return [];
  }
  const lookups = await loadStockCountLineLookups(tx, lines);
  return assembleStockCountLines(lines, lookups);
}
