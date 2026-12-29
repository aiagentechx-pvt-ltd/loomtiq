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

/** Each stock key whose own on-hand is above zero. A zero key and a negative key stay out. */
function positiveStockKeys(tx: AppDatabase, filter: StockGroupFilter) {
  const keyOnHand = sql`sum(${balance.qtyBase})`;
  return tx
    .select({
      stockKeyId: sql<string>`${stockKey.id}`.as('stock_key_id'),
      itemId: sql<string>`${stockKey.itemId}`.as('item_id'),
      itemCode: sql<string>`${itemCopy.code}`.as('item_code'),
      itemName: sql<string>`${itemCopy.name}`.as('item_name'),
      lotId: sql<string | null>`${stockKey.lotId}`.as('lot_id'),
      lotCode: sql<string | null>`${lot.code}`.as('lot_code'),
      locationId: sql<string>`${stockKey.locationId}`.as('location_id'),
      locationCode: sql<string>`${location.code}`.as('location_code'),
      locationPath: sql<string>`${location.path}`.as('location_path'),
      baseUnitId: sql<string>`${itemCopy.baseUnitId}`.as('base_unit_id'),
      onHand: sql`${keyOnHand}`.as('on_hand'),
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
    .groupBy(
      stockKey.id,
      stockKey.itemId,
      itemCopy.code,
      itemCopy.name,
      stockKey.lotId,
      lot.code,
      stockKey.locationId,
      location.code,
      location.path,
      itemCopy.baseUnitId,
    )
    .having(sql`${keyOnHand} > 0`)
    .as('positive_stock_key');
}

/**
 * Stock in physical locations with on-hand above zero, summed by item and lot or by place,
 * and by base unit. One statement. Units stay on separate rows.
 */
export function groupStock(tx: AppDatabase, filter: StockGroupFilter) {
  const keys = positiveStockKeys(tx, filter);
  const onHand = sql`sum(${keys.onHand})`;
  const stockLineCount = sql<number>`count(${keys.stockKeyId})`.mapWith(Number);
  const grouped = tx
    .select({
      itemId: filter.groupBy === 'item_lot' ? keys.itemId : sql<string | null>`null`,
      itemCode: filter.groupBy === 'item_lot' ? keys.itemCode : sql<string | null>`null`,
      itemName: filter.groupBy === 'item_lot' ? keys.itemName : sql<string | null>`null`,
      lotId: filter.groupBy === 'item_lot' ? keys.lotId : sql<string | null>`null`,
      lotCode: filter.groupBy === 'item_lot' ? keys.lotCode : sql<string | null>`null`,
      locationId: filter.groupBy === 'place' ? keys.locationId : sql<string | null>`null`,
      locationCode: filter.groupBy === 'place' ? keys.locationCode : sql<string | null>`null`,
      locationPath: filter.groupBy === 'place' ? keys.locationPath : sql<string | null>`null`,
      baseUnitId: keys.baseUnitId,
      onHand: sql<string>`${onHand}::text`.mapWith(String),
      stockLineCount,
    })
    .from(keys);

  if (filter.groupBy === 'item_lot') {
    return grouped
      .groupBy(keys.itemId, keys.itemCode, keys.itemName, keys.lotId, keys.lotCode, keys.baseUnitId)
      .orderBy(asc(keys.itemCode), asc(keys.lotCode), asc(keys.itemId), asc(keys.lotId));
  }
  return grouped
    .groupBy(keys.locationId, keys.locationCode, keys.locationPath, keys.baseUnitId)
    .orderBy(asc(keys.locationPath), asc(keys.locationId), asc(keys.baseUnitId));
}
