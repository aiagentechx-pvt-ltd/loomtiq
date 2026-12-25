import { and, asc, eq, gt, inArray, isNotNull, not, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { unclassifiedStateKey, type StockStateRule } from '../domain/stock-state';
import { handlingUnit } from './handling-unit-schema';
import {
  balance,
  itemCopy,
  itemVariantCopy,
  location,
  lot,
  movement,
  movementLine,
  stockKey,
} from './schema';
import { matchesSearch } from './stock-search-condition';

const physicalTypes = [...physicalLocationTypes];

/** Each id is one parameter, and PostgreSQL takes at most 65,535 of them in one statement. */
const MAX_STOCK_KEYS_PER_STATEMENT = 10_000;

export interface StockLineRow {
  stockKeyId: string;
  branchId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  baseUnitId: string;
  variantId: string | null;
  variantCode: string | null;
  variantLabel: string | null;
  lotId: string | null;
  lotCode: string | null;
  handlingUnitId: string | null;
  handlingUnitCode: string | null;
  handlingUnitTypeKey: string | null;
  locationId: string;
  locationCode: string;
  locationType: string;
  locationPath: string;
  status: string;
  statusReason: string | null;
  onHand: string;
  reserved: string;
}

export interface StockSummaryGroup {
  locationType: string;
  status: string;
  statusReason: string | null;
  baseUnitId: string;
  quantity: string;
  stockLineCount: number;
}

function onHandAboveZero(): SQL {
  return sql`coalesce(sum(${balance.qtyBase}), 0) > 0`;
}

/** Keeps keys whose state, by these rules in order, is `stateKey`. */
interface StockStateFilter {
  rules: readonly StockStateRule[];
  stateKey: string;
}

interface StockListFilter {
  state?: StockStateFilter | undefined;
  search?: string | undefined;
  itemId?: string | undefined;
  variantId?: string | undefined;
  locationId?: string | undefined;
  locationType?: string | undefined;
  status?: string | undefined;
  afterId?: string | undefined;
}

/** A rule's lists all contain the key's value; a missing list allows anything, a missing reason fails a listed one. */
function ruleMatches(rule: StockStateRule): SQL {
  return (
    and(
      rule.locationTypes ? inArray(location.locationType, rule.locationTypes) : undefined,
      rule.statuses ? inArray(stockKey.status, rule.statuses) : undefined,
      rule.statusReasons
        ? and(isNotNull(stockKey.statusReason), inArray(stockKey.statusReason, rule.statusReasons))
        : undefined,
    ) ?? sql`true`
  );
}

/** Same meaning as `classifyStockState`: rule k matches and no earlier rule does; no rule at all is `unclassified`. */
function stockStateCondition(rules: readonly StockStateRule[], stateKey: string): SQL {
  const matches = rules.map(ruleMatches);
  const firstMatches = rules.flatMap((rule, index) =>
    rule.stateKey === stateKey
      ? [and(ruleMatches(rule), ...matches.slice(0, index).map((earlier) => not(earlier)))]
      : [],
  );
  const noRuleMatches =
    stateKey === unclassifiedStateKey ? [and(...matches.map((match) => not(match)))] : [];
  return or(...firstMatches, ...noRuleMatches) ?? sql`false`;
}

function stockFilter(tx: AppDatabase, filter: StockListFilter): SQL | undefined {
  const search = filter.search?.trim();
  return and(
    inArray(location.locationType, physicalTypes),
    filter.itemId ? eq(stockKey.itemId, filter.itemId) : undefined,
    filter.variantId ? eq(stockKey.variantId, filter.variantId) : undefined,
    filter.locationId ? eq(stockKey.locationId, filter.locationId) : undefined,
    filter.locationType ? eq(location.locationType, filter.locationType) : undefined,
    filter.status ? eq(stockKey.status, filter.status) : undefined,
    filter.afterId ? gt(stockKey.id, filter.afterId) : undefined,
    filter.state ? stockStateCondition(filter.state.rules, filter.state.stateKey) : undefined,
    search ? matchesSearch(tx, search) : undefined,
  );
}

/** Keys in physical locations with on-hand above zero, oldest id first. */
async function listPhysicalStockKeys(
  tx: AppDatabase,
  filter: StockListFilter,
  limit: number,
): Promise<{ id: string }[]> {
  return tx
    .select({ id: stockKey.id })
    .from(stockKey)
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .where(stockFilter(tx, filter))
    .groupBy(stockKey.id)
    .having(onHandAboveZero())
    .orderBy(asc(stockKey.id))
    .limit(limit);
}

/** Paged stock keys with on-hand above zero, in one query with a limit. */
export async function pageStockKeyIds(
  tx: AppDatabase,
  filter: {
    state?: StockStateFilter | undefined;
    search?: string | undefined;
    itemId?: string | undefined;
    variantId?: string | undefined;
    locationId?: string | undefined;
    locationType?: string | undefined;
    status?: string | undefined;
    afterId?: string | undefined;
    limit: number;
  },
): Promise<string[]> {
  const { limit, ...rest } = filter;
  const rows = await listPhysicalStockKeys(tx, rest, limit);
  return rows.map((row) => row.id);
}

/** What identifies a line: every column `loadStockLines` reads that is not summed. */
const stockLineGroupColumns = [
  stockKey.id,
  stockKey.branchId,
  itemCopy.id,
  itemCopy.code,
  itemCopy.name,
  itemCopy.baseUnitId,
  stockKey.variantId,
  itemVariantCopy.code,
  itemVariantCopy.label,
  lot.id,
  lot.code,
  handlingUnit.id,
  handlingUnit.code,
  handlingUnit.typeKey,
  location.id,
  location.code,
  location.locationType,
  location.path,
  stockKey.status,
  stockKey.statusReason,
];

const stockLineFields = {
  stockKeyId: stockKey.id,
  branchId: stockKey.branchId,
  itemId: itemCopy.id,
  itemCode: itemCopy.code,
  itemName: itemCopy.name,
  baseUnitId: itemCopy.baseUnitId,
  variantId: stockKey.variantId,
  variantCode: itemVariantCopy.code,
  variantLabel: itemVariantCopy.label,
  lotId: lot.id,
  lotCode: lot.code,
  handlingUnitId: handlingUnit.id,
  handlingUnitCode: handlingUnit.code,
  handlingUnitTypeKey: handlingUnit.typeKey,
  locationId: location.id,
  locationCode: location.code,
  locationType: location.locationType,
  locationPath: location.path,
  status: stockKey.status,
  statusReason: stockKey.statusReason,
  onHand: sql<string>`coalesce(sum(${balance.qtyBase}), 0)::text`.mapWith(String),
  reserved: sql<string>`coalesce(sum(${balance.reservedBase}), 0)::text`.mapWith(String),
};

/** Full stock line fields for the page's ids, ordered by stock key id. */
export async function loadStockLines(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<StockLineRow[]> {
  if (stockKeyIds.length === 0) {
    return [];
  }
  return tx
    .select(stockLineFields)
    .from(stockKey)
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .leftJoin(
      itemVariantCopy,
      and(
        eq(itemVariantCopy.tenantId, stockKey.tenantId),
        eq(itemVariantCopy.id, stockKey.variantId),
      ),
    )
    .leftJoin(lot, and(eq(lot.tenantId, stockKey.tenantId), eq(lot.id, stockKey.lotId)))
    .leftJoin(
      handlingUnit,
      and(
        eq(handlingUnit.tenantId, stockKey.tenantId),
        eq(handlingUnit.id, stockKey.handlingUnitId),
      ),
    )
    .where(
      and(inArray(stockKey.id, [...stockKeyIds]), inArray(location.locationType, physicalTypes)),
    )
    .groupBy(...stockLineGroupColumns)
    .having(onHandAboveZero())
    .orderBy(asc(stockKey.id));
}

async function latestPostedAt(
  tx: AppDatabase,
  column: typeof movementLine.fromStockKeyId | typeof movementLine.toStockKeyId,
  ids: string[],
) {
  return tx
    .select({
      stockKeyId: column,
      postedAt: sql<Date>`max(${movement.postedAt})`.mapWith((value) =>
        value instanceof Date ? value : new Date(String(value)),
      ),
    })
    .from(movementLine)
    .innerJoin(
      movement,
      and(eq(movement.tenantId, movementLine.tenantId), eq(movement.id, movementLine.movementId)),
    )
    .where(inArray(column, ids))
    .groupBy(column);
}

/**
 * Latest posted_at per stock key. A line that touches two page keys contributes
 * to both, so we aggregate from and to separately and take the max.
 */
export async function lastMovementsForKeys(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<Map<string, Date>> {
  if (stockKeyIds.length === 0) {
    return new Map();
  }
  const ids = [...stockKeyIds];
  const fromRows = await latestPostedAt(tx, movementLine.fromStockKeyId, ids);
  const toRows = await latestPostedAt(tx, movementLine.toStockKeyId, ids);
  const latest = new Map<string, Date>();
  for (const row of [...fromRows, ...toRows]) {
    const previous = latest.get(row.stockKeyId);
    if (previous === undefined || row.postedAt > previous) {
      latest.set(row.stockKeyId, row.postedAt);
    }
  }
  return latest;
}

/** Groups on-hand stock by location type, status, reason and base unit. */
export async function summarizeStock(
  tx: AppDatabase,
  locationId: string | undefined,
): Promise<StockSummaryGroup[]> {
  // Start from balance so this query does not clone the stock_key join chain.
  return tx
    .select({
      locationType: location.locationType,
      status: stockKey.status,
      statusReason: stockKey.statusReason,
      baseUnitId: itemCopy.baseUnitId,
      quantity: sql<string>`coalesce(sum(${balance.qtyBase}), 0)::text`.mapWith(String),
      stockLineCount: sql<number>`count(distinct ${stockKey.id})::int`.mapWith(Number),
    })
    .from(balance)
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, balance.tenantId), eq(stockKey.id, balance.stockKeyId)),
    )
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .where(
      and(
        inArray(location.locationType, physicalTypes),
        locationId ? eq(stockKey.locationId, locationId) : undefined,
      ),
    )
    .groupBy(location.locationType, stockKey.status, stockKey.statusReason, itemCopy.baseUnitId)
    .having(onHandAboveZero());
}

/** The type of the location a stock key sits in, or null when the key is not visible. */
export async function queryStockKeyLocationType(
  tx: AppDatabase,
  stockKeyId: string,
): Promise<string | null> {
  const [row] = await tx
    .select({ locationType: location.locationType })
    .from(stockKey)
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .where(eq(stockKey.id, stockKeyId));
  return row?.locationType ?? null;
}

export interface StockKeyPlaceRow {
  stockKeyId: string;
  locationId: string;
  code: string;
  name: string;
  locationType: string;
}

/** Runs a query over any number of ids, one statement per chunk; no statement for no ids. */
async function queryInChunks<Row>(
  stockKeyIds: readonly string[],
  queryChunk: (chunk: string[]) => Promise<Row[]>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let start = 0; start < stockKeyIds.length; start += MAX_STOCK_KEYS_PER_STATEMENT) {
    rows.push(
      ...(await queryChunk(stockKeyIds.slice(start, start + MAX_STOCK_KEYS_PER_STATEMENT))),
    );
  }
  return rows;
}

/**
 * The place each of the given stock keys sits in, one statement per chunk of ids; an unknown key
 * has no row.
 */
export async function queryStockKeyPlaces(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<StockKeyPlaceRow[]> {
  return queryInChunks(stockKeyIds, (chunk) => queryPlacesOfChunk(tx, chunk));
}

function queryPlacesOfChunk(tx: AppDatabase, stockKeyIds: string[]): Promise<StockKeyPlaceRow[]> {
  return tx
    .select({
      stockKeyId: stockKey.id,
      locationId: location.id,
      code: location.code,
      name: location.name,
      locationType: location.locationType,
    })
    .from(stockKey)
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .where(inArray(stockKey.id, stockKeyIds));
}

export interface StockKeyTrackingRow {
  stockKeyId: string;
  lotId: string | null;
  handlingUnitId: string | null;
  handlingUnitTypeKey: string | null;
}

/**
 * The lot and handling unit on each of the given stock keys, one statement per chunk of ids; an
 * unknown key has no row.
 */
export async function queryStockKeyTracking(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<StockKeyTrackingRow[]> {
  return queryInChunks(stockKeyIds, (chunk) =>
    tx
      .select({
        stockKeyId: stockKey.id,
        lotId: stockKey.lotId,
        handlingUnitId: stockKey.handlingUnitId,
        handlingUnitTypeKey: handlingUnit.typeKey,
      })
      .from(stockKey)
      .leftJoin(
        handlingUnit,
        and(
          eq(handlingUnit.tenantId, stockKey.tenantId),
          eq(handlingUnit.id, stockKey.handlingUnitId),
        ),
      )
      .where(inArray(stockKey.id, chunk)),
  );
}
