import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { balance, location, stockKey } from './schema';
import { stockCountLocation } from './stock-count-schema';

export interface PlaceRackLocationRow {
  readonly id: string;
  readonly parentId: string | null;
  readonly code: string;
  readonly name: string;
  readonly path: string;
}

const locationColumns = {
  id: location.id,
  parentId: location.parentId,
  code: location.code,
  name: location.name,
  path: location.path,
};

/** One location in the caller's scope, or null when it is not visible. */
export async function findPlaceRackLocation(
  tx: AppDatabase,
  locationId: string,
): Promise<PlaceRackLocationRow | null> {
  const rows = await tx.select(locationColumns).from(location).where(eq(location.id, locationId));
  return rows[0] ?? null;
}

/**
 * The rack and its active places in one statement, by path. The requested place stays in the
 * list even when it is inactive, so the screen can always mark it.
 */
export function findRackAndPlaces(
  tx: AppDatabase,
  input: { readonly rackId: string; readonly requestedId: string },
): Promise<PlaceRackLocationRow[]> {
  return tx
    .select(locationColumns)
    .from(location)
    .where(
      or(
        eq(location.id, input.rackId),
        eq(location.id, input.requestedId),
        and(eq(location.parentId, input.rackId), eq(location.active, true)),
      ),
    )
    .orderBy(asc(location.path), asc(location.id));
}

/** Names of locations by id, in one statement. */
export async function findLocationNames(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ id: location.id, name: location.name })
    .from(location)
    .where(inArray(location.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/**
 * The places, among those asked, where any stock key's on-hand (its balance stripes summed) is
 * not zero. A negative on-hand still occupies the place.
 */
export async function findPlacesInUse(
  tx: AppDatabase,
  placeIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (placeIds.length === 0) {
    return new Set();
  }
  const rows = await tx
    .select({ locationId: stockKey.locationId })
    .from(balance)
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, balance.tenantId), eq(stockKey.id, balance.stockKeyId)),
    )
    .where(inArray(stockKey.locationId, [...placeIds]))
    .groupBy(stockKey.locationId, stockKey.id)
    .having(sql`sum(${balance.qtyBase}) <> 0`);
  return new Set(rows.map((row) => row.locationId));
}

/**
 * The places, among those asked, that an open count freezes, whatever items it lists. It starts
 * from the count's places, so an empty frozen place is found too (partial index
 * `stock_count_location_freezing_idx`).
 */
export async function findPlacesFrozenByCount(
  tx: AppDatabase,
  placeIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (placeIds.length === 0) {
    return new Set();
  }
  const rows = await tx
    .selectDistinct({ locationId: stockCountLocation.locationId })
    .from(stockCountLocation)
    .where(
      and(
        eq(stockCountLocation.freezing, true),
        inArray(stockCountLocation.locationId, [...placeIds]),
      ),
    );
  return new Set(rows.map((row) => row.locationId));
}
