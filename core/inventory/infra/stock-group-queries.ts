import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { StockStateRule } from '../domain/stock-state';
import { physicalLocationTypes } from '../domain/location-type';
import { balance, itemCopy, location, lot, stockKey } from './schema';
import { matchesSearch } from './stock-search-condition';
import { stockStateCondition } from './stock-queries';

const physicalTypes = [...physicalLocationTypes];

export interface StockGroupFilter {
  readonly groupBy: 'item_lot' | 'place';
  readonly search?: string | undefined;
  readonly itemId?: string | undefined;
  readonly variantId?: string | undefined;
  readonly locationId?: string | undefined;
  readonly locationType?: string | undefined;
  readonly status?: string | undefined;
  readonly lotId?: string | undefined;
  readonly state?: { readonly rules: readonly StockStateRule[]; readonly stateKey: string } | undefined;
}

export interface StockGroupRow {
  readonly itemId: string | null;
  readonly itemCode: string | null;
  readonly itemName: string | null;
  readonly lotId: string | null;
  readonly lotCode: string | null;
  readonly locationId: string | null;
  readonly locationCode: string | null;
  readonly locationPath: string | null;
  readonly baseUnitId: string;
  readonly onHand: string;
  readonly stockLineCount: number;
}

function groupFilter(tx: AppDatabase, filter: StockGroupFilter): SQL | undefined {
  const search = filter.search?.trim();
  return and(
    inArray(location.locationType, physicalTypes),
    filter.itemId ? eq(stockKey.itemId, filter.itemId) : undefined,
    filter.variantId ? eq(stockKey.variantId, filter.variantId) : undefined,
    filter.locationId ? eq(stockKey.locationId, filter.locationId) : undefined,
    filter.locationType ? eq(location.locationType, filter.locationType) : undefined,
    filter.status ? eq(stockKey.status, filter.status) : undefined,
    filter.lotId ? eq(stockKey.lotId, filter.lotId) : undefined,
    filter.state ? stockStateCondition(filter.state.rules, filter.state.stateKey) : undefined,
    search ? matchesSearch(tx, search) : undefined,
  );
}

/**
 * Stock in physical locations with on-hand above zero, summed by item and lot or by place,
 * and by base unit. One statement. Units stay on separate rows.
 */
export function groupStock(tx: AppDatabase, filter: StockGroupFilter) {
  const onHand = sql`sum(${balance.qtyBase})`;
  const stockLineCount = sql<number>`count(distinct ${stockKey.id})`.mapWith(Number);
  const grouped = tx
    .select({
      itemId: filter.groupBy === 'item_lot' ? stockKey.itemId : sql<string | null>`null`,
      itemCode: filter.groupBy === 'item_lot' ? itemCopy.code : sql<string | null>`null`,
      itemName: filter.groupBy === 'item_lot' ? itemCopy.name : sql<string | null>`null`,
      lotId: filter.groupBy === 'item_lot' ? stockKey.lotId : sql<string | null>`null`,
      lotCode: filter.groupBy === 'item_lot' ? lot.code : sql<string | null>`null`,
      locationId: filter.groupBy === 'place' ? stockKey.locationId : sql<string | null>`null`,
      locationCode: filter.groupBy === 'place' ? location.code : sql<string | null>`null`,
      locationPath: filter.groupBy === 'place' ? location.path : sql<string | null>`null`,
      baseUnitId: itemCopy.baseUnitId,
      onHand: sql<string>`${onHand}::text`.mapWith(String),
      stockLineCount,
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
    .leftJoin(lot, and(eq(lot.tenantId, stockKey.tenantId), eq(lot.id, stockKey.lotId)))
    .where(groupFilter(tx, filter))
    .having(sql`${onHand} > 0`);

  if (filter.groupBy === 'item_lot') {
    return grouped
      .groupBy(stockKey.itemId, itemCopy.code, itemCopy.name, stockKey.lotId, lot.code, itemCopy.baseUnitId)
      .orderBy(asc(itemCopy.code), asc(lot.code), asc(stockKey.itemId), asc(stockKey.lotId));
  }
  return grouped
    .groupBy(stockKey.locationId, location.code, location.path, itemCopy.baseUnitId)
    .orderBy(asc(location.path), asc(stockKey.locationId), asc(itemCopy.baseUnitId));
}
