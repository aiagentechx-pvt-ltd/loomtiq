import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { balance, location, stockKey } from './schema';

/** An available stock key of the item, with its on-hand in the base unit. */
export interface PickKeyRow {
  readonly stockKeyId: string;
  readonly lotId: string | null;
  readonly handlingUnitId: string | null;
  /** The stock key's creation: when stock first arrived at that place. */
  readonly firstInAt: Date;
  readonly onHand: string;
}

export interface PickKeyFilter {
  readonly branchId: string;
  readonly itemId: string;
  /** One place only; every physical place of the branch when left out. */
  readonly placeId: string | undefined;
}

/**
 * The driving query: the item's available stock with on-hand above zero at the branch's physical
 * places, in stock key id order. Lots and handling units are looked up by id afterwards, never joined
 * here (#531).
 */
export function findPickKeys(tx: AppDatabase, filter: PickKeyFilter): Promise<PickKeyRow[]> {
  return tx
    .select({
      stockKeyId: stockKey.id,
      lotId: stockKey.lotId,
      handlingUnitId: stockKey.handlingUnitId,
      firstInAt: stockKey.createdAt,
      onHand: sql<string>`sum(${balance.qtyBase})::text`.mapWith(String),
    })
    .from(stockKey)
    .innerJoin(
      location,
      and(eq(location.id, stockKey.locationId), eq(location.tenantId, stockKey.tenantId)),
    )
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .where(
      and(
        eq(stockKey.branchId, filter.branchId),
        eq(stockKey.itemId, filter.itemId),
        eq(stockKey.status, 'available'),
        inArray(location.locationType, [...physicalLocationTypes]),
        filter.placeId === undefined ? undefined : eq(stockKey.locationId, filter.placeId),
      ),
    )
    .groupBy(stockKey.id, stockKey.lotId, stockKey.handlingUnitId, stockKey.createdAt)
    .having(sql`sum(${balance.qtyBase}) > 0`)
    .orderBy(asc(stockKey.id));
}
