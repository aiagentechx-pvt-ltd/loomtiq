import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { fixedDecimal } from '@loomtiq/decimal';
import { QUANTITY_PRECISION, QUANTITY_SCALE } from '@loomtiq/quantity';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type { CountScopePlace } from '../domain/stock-count-scope';
import { balance, itemCopy, location, stockKey } from './schema';
import {
  stockCount,
  stockCountItem,
  stockCountLine,
  stockCountLocation,
} from './stock-count-schema';

const STOCK_COUNT_INSERT_CHUNK = 1000;
const COUNTING_STATE = 'counting';

export interface CountScopeFilter {
  readonly locationIds: readonly string[];
  readonly itemIds: readonly string[];
}

export interface StockToCount {
  readonly stockKeyId: string;
  readonly expectedBase: string;
}

export interface FreezingCountOnPlace {
  readonly number: string;
  readonly placeCode: string;
}

export interface NewStockCount {
  readonly id: string;
  readonly branchId: string;
  readonly number: string;
  readonly blind: boolean;
  readonly openedOn: string;
  readonly frozenAt: Date;
  readonly openedByName: string;
}

export interface NewStockCountPlace {
  readonly locationId: string;
  readonly named: boolean;
}

export interface NewStockCountLine {
  readonly id: string;
  readonly lineNo: number;
  readonly stockKeyId: string;
  readonly expectedBase: string;
}

function scopeWhere(scope: CountScopeFilter) {
  const places = inArray(stockKey.locationId, [...scope.locationIds]);
  if (scope.itemIds.length === 0) {
    return places;
  }
  return and(places, inArray(stockKey.itemId, [...scope.itemIds]));
}

function keysWithOnHand() {
  return sql`sum(${balance.qtyBase}) > 0`;
}

function onHandSum() {
  return sql<string>`sum(${balance.qtyBase})::text`.mapWith(String);
}

async function insertInChunks<Row>(
  rows: readonly Row[],
  insertChunk: (chunk: Row[]) => Promise<void>,
): Promise<void> {
  for (let start = 0; start < rows.length; start += STOCK_COUNT_INSERT_CHUNK) {
    await insertChunk(rows.slice(start, start + STOCK_COUNT_INSERT_CHUNK));
  }
}

/** Active places of one branch, for resolving a count's named places and the places under them. */
export async function findBranchPlaces(
  tx: AppDatabase,
  branchId: string,
): Promise<CountScopePlace[]> {
  return tx
    .select({
      id: location.id,
      path: location.path,
      code: location.code,
      locationType: location.locationType,
      active: location.active,
    })
    .from(location)
    .where(and(eq(location.branchId, branchId), eq(location.active, true)));
}

/** How many stock keys in the scope have on-hand above zero, stripes summed. */
export async function countStockToCount(tx: AppDatabase, scope: CountScopeFilter): Promise<number> {
  if (scope.locationIds.length === 0) {
    return 0;
  }
  const rows = await tx
    .select({ stockKeyId: stockKey.id })
    .from(stockKey)
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .where(scopeWhere(scope))
    .groupBy(stockKey.id)
    .having(keysWithOnHand());
  return rows.length;
}

/** Holds the scope's place rows until the transaction ends, in id order. */
export async function lockPlacesForCount(
  tx: AppDatabase,
  locationIds: readonly string[],
): Promise<void> {
  if (locationIds.length === 0) {
    return;
  }
  await tx
    .select({ id: location.id })
    .from(location)
    .where(inArray(location.id, [...locationIds]))
    .orderBy(asc(location.id))
    .for('update');
}

/** One freezing count that already covers a scope place, or null. */
export async function findFreezingCountsOnPlaces(
  tx: AppDatabase,
  locationIds: readonly string[],
): Promise<FreezingCountOnPlace | null> {
  if (locationIds.length === 0) {
    return null;
  }
  const rows = await tx
    .select({
      number: stockCount.number,
      placeCode: location.code,
    })
    .from(stockCountLocation)
    .innerJoin(
      stockCount,
      and(
        eq(stockCount.tenantId, stockCountLocation.tenantId),
        eq(stockCount.id, stockCountLocation.stockCountId),
      ),
    )
    .innerJoin(
      location,
      and(
        eq(location.tenantId, stockCountLocation.tenantId),
        eq(location.id, stockCountLocation.locationId),
      ),
    )
    .where(
      and(
        eq(stockCountLocation.freezing, true),
        inArray(stockCountLocation.locationId, [...locationIds]),
      ),
    )
    .orderBy(asc(stockCount.number))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Holds the scope's balance rows until the transaction ends, in stock key id then stripe order,
 * the same order postings use. Only the balance rows are locked.
 */
export async function lockBalancesForCount(
  tx: AppDatabase,
  scope: CountScopeFilter,
): Promise<void> {
  if (scope.locationIds.length === 0) {
    return;
  }
  // The scope's keys come from a subquery, not a join: `FOR SHARE OF` cannot name a
  // schema-qualified table, and a plain `FOR SHARE` over a join would lock the stock keys too.
  const scopeKeys = tx.select({ id: stockKey.id }).from(stockKey).where(scopeWhere(scope));
  await tx
    .select({ stockKeyId: balance.stockKeyId, stripe: balance.stripe })
    .from(balance)
    .where(inArray(balance.stockKeyId, scopeKeys))
    .orderBy(asc(balance.stockKeyId), asc(balance.stripe))
    .for('share');
}

/** Keys in the scope with on-hand above zero, ordered by place path, item code, then key id. */
export async function findStockToCount(
  tx: AppDatabase,
  scope: CountScopeFilter,
): Promise<StockToCount[]> {
  if (scope.locationIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({
      stockKeyId: stockKey.id,
      expectedBase: onHandSum(),
    })
    .from(stockKey)
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .where(scopeWhere(scope))
    .groupBy(stockKey.id, location.path, itemCopy.code)
    .having(keysWithOnHand())
    .orderBy(asc(location.path), asc(itemCopy.code), asc(stockKey.id));
  return rows.map((row) => ({
    stockKeyId: row.stockKeyId,
    expectedBase: fixedDecimal(
      row.expectedBase,
      QUANTITY_PRECISION,
      QUANTITY_SCALE,
      'expected_base',
    ),
  }));
}

/** Stores the count, its places, items and snapshot lines. Places and lines go in chunks. */
export async function insertStockCount(
  tx: AppDatabase,
  input: {
    stamp: WriteStamp;
    count: NewStockCount;
    places: readonly NewStockCountPlace[];
    itemIds: readonly string[];
    lines: readonly NewStockCountLine[];
  },
): Promise<void> {
  const { stamp, count, places, itemIds, lines } = input;
  const rowStamp = { ...stampInsert(stamp), branchId: count.branchId };
  await tx.insert(stockCount).values({
    ...rowStamp,
    id: count.id,
    number: count.number,
    state: COUNTING_STATE,
    blind: count.blind,
    openedOn: count.openedOn,
    frozenAt: count.frozenAt,
    openedByName: count.openedByName,
  });
  await insertInChunks(places, async (chunk) => {
    await tx.insert(stockCountLocation).values(
      chunk.map((place) => ({
        ...rowStamp,
        id: uuidv7(),
        stockCountId: count.id,
        locationId: place.locationId,
        named: place.named,
        freezing: true,
      })),
    );
  });
  if (itemIds.length > 0) {
    await tx.insert(stockCountItem).values(
      itemIds.map((itemId) => ({
        ...rowStamp,
        id: uuidv7(),
        stockCountId: count.id,
        itemId,
      })),
    );
  }
  await insertInChunks(lines, async (chunk) => {
    await tx.insert(stockCountLine).values(
      chunk.map((line) => ({
        ...rowStamp,
        id: line.id,
        stockCountId: count.id,
        lineNo: line.lineNo,
        stockKeyId: line.stockKeyId,
        expectedBase: line.expectedBase,
      })),
    );
  });
}

export {
  changeStockCountState,
  findCountLines,
  findLinesToPost,
  findStockWithoutLine,
  findUncountedLines,
  lockStockCount,
  markStockCountPosted,
  recordCountedLine,
  releaseCountFreeze,
  setPostedMovements,
  type CountLineRecord,
  type CountLineToPost,
  type StockCountRecord,
} from './stock-count-progress-repository';
