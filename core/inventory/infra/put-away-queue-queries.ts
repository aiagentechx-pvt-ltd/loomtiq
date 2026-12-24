import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { balance, location, stockKey } from './schema';

/** Where received stock waits to be put away. */
export const putAwayPlaceTypes = ['receiving', 'quality'] as const;

/** A stock key waiting at a receiving or quality place, of any status, with its on-hand in the base unit. */
export interface PutAwayKeyRow {
  readonly stockKeyId: string;
  readonly itemId: string;
  readonly lotId: string | null;
  readonly handlingUnitId: string | null;
  readonly locationId: string;
  readonly locationType: string;
  readonly status: string;
  readonly statusReason: string | null;
  readonly onHand: string;
}

/**
 * The driving query: every stock key with on-hand above zero at a receiving or quality place.
 * Row-level security keeps it to the caller's branches. Items, lots and places are looked up
 * by id afterwards, never joined here (#531).
 */
export function findPutAwayKeys(tx: AppDatabase): Promise<PutAwayKeyRow[]> {
  return tx
    .select({
      stockKeyId: stockKey.id,
      itemId: stockKey.itemId,
      lotId: stockKey.lotId,
      handlingUnitId: stockKey.handlingUnitId,
      locationId: stockKey.locationId,
      locationType: location.locationType,
      status: stockKey.status,
      statusReason: stockKey.statusReason,
      onHand: sql<string>`sum(${balance.qtyBase})::text`.mapWith(String),
    })
    .from(balance)
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, balance.tenantId), eq(stockKey.id, balance.stockKeyId)),
    )
    .innerJoin(
      location,
      and(eq(location.id, stockKey.locationId), eq(location.tenantId, stockKey.tenantId)),
    )
    .where(inArray(location.locationType, [...putAwayPlaceTypes]))
    .groupBy(
      stockKey.id,
      stockKey.itemId,
      stockKey.lotId,
      stockKey.handlingUnitId,
      stockKey.locationId,
      location.locationType,
      stockKey.status,
      stockKey.statusReason,
    )
    .having(sql`sum(${balance.qtyBase}) > 0`)
    .orderBy(asc(stockKey.id));
}
