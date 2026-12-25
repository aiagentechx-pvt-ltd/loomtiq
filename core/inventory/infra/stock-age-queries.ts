import { and, asc, count, countDistinct, eq, gt, inArray, lte, notInArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { virtualLocationTypes } from '../domain/location-type';
import { location } from './schema';
import { stockKeyHistory } from './stock-key-history';

/** With the virtual places, what `stockLinePlaceTypes` of the stock measures leaves out. */
const PRODUCTION_PLACE = 'production';

/** Its own list, not a join of the places: see `stock-key-history.ts`. */
interface PlacesOutsideWarehouse {
  /** Stock there is with production, not in the warehouse. */
  readonly productionIds: readonly string[];
  /** Suppliers, customers and the like: stock that goes there has left. */
  readonly virtualIds: readonly string[];
}

export async function findPlacesOutsideWarehouse(
  tx: AppDatabase,
  branchId: string,
): Promise<PlacesOutsideWarehouse> {
  const places = await tx
    .select({ id: location.id, locationType: location.locationType })
    .from(location)
    .where(
      and(
        eq(location.branchId, branchId),
        inArray(location.locationType, [PRODUCTION_PLACE, ...virtualLocationTypes]),
      ),
    );
  const isProduction = (place: { locationType: string }) => place.locationType === PRODUCTION_PLACE;
  return {
    productionIds: places.filter(isProduction).map(({ id }) => id),
    virtualIds: places.filter((place) => !isProduction(place)).map(({ id }) => id),
  };
}

interface StockAgeScope {
  readonly branchId: string;
  readonly places: PlacesOutsideWarehouse;
}

/**
 * Every stock key with the day its stock first came in. Put-away, a new status and a return from
 * production give stock another key, so the day is looked up over all keys of the same item,
 * variant, lot and handling unit. Packing changes the unit too: then it is the first day of the
 * item, variant and lot.
 */
function datedStockKeys(tx: AppDatabase, { branchId, places }: StockAgeScope) {
  const key = stockKeyHistory(tx, branchId);
  const packageId = sql<string>`coalesce(${key.handlingUnitId}, ${key.stockKeyId})`;
  const sameLot = sql`${key.itemId}, ${key.variantId}, ${key.lotId}`;
  const sameUnit = sql`${sameLot}, ${key.handlingUnitId}`;
  // A line of an inbound type may also go out, to a virtual place: that brings nothing in.
  const isHere = notInArray(key.locationId, [...places.virtualIds]);
  const firstDayIn = sql`min(${key.cameInOn}) filter (where ${isHere})`;
  return tx
    .select({
      packageId: packageId.as('package_id'),
      itemId: key.itemId,
      variantId: key.variantId,
      lotId: key.lotId,
      locationId: key.locationId,
      onHand: key.onHand,
      // Over all keys of the package, also those that are empty now: taking stock out moves it too.
      packageLastMovedOn: sql<string>`max(${key.lastMovedOn}) over (partition by ${packageId})`.as(
        'package_last_moved_on',
      ),
      firstReceivedOn: sql<string>`case
        when bool_or(${key.isRepacked}) over (partition by ${sameUnit})
        then ${firstDayIn} over (partition by ${sameLot})
        else ${firstDayIn} over (partition by ${sameUnit})
      end`.as('first_received_on'),
    })
    .from(key)
    .as('dated_stock_key');
}

/** The branch's stock lines now, each with its first and its last day, at the places of the stock measures. */
function datedStockLines(tx: AppDatabase, scope: StockAgeScope) {
  const key = datedStockKeys(tx, scope);
  return tx
    .select({
      packageId: key.packageId,
      itemId: key.itemId,
      variantId: key.variantId,
      lotId: key.lotId,
      onHand: key.onHand,
      firstReceivedOn: key.firstReceivedOn,
      packageLastMovedOn: key.packageLastMovedOn,
    })
    .from(key)
    .where(and(gt(key.onHand, '0'), notInArray(key.locationId, [...scope.places.productionIds])))
    .as('dated_stock_line');
}

/** How many packages first came in on each day. A package is as old as its oldest stock. */
export async function countPackagesByFirstReceipt(tx: AppDatabase, scope: StockAgeScope) {
  const line = datedStockLines(tx, scope);
  const stockPackage = tx
    .select({
      firstReceivedOn: sql<string>`min(${line.firstReceivedOn})`.as('package_first_received_on'),
    })
    .from(line)
    .groupBy(line.packageId)
    .as('stock_package');
  return tx
    .select({
      firstReceivedOn: sql<string>`${stockPackage.firstReceivedOn}::text`,
      packages: count(),
    })
    .from(stockPackage)
    .groupBy(stockPackage.firstReceivedOn);
}

/** The stock lines whose package did not move after the day. Null: every line. */
interface IdleStockFilter extends StockAgeScope {
  readonly lastMovedOnOrBefore: string | null;
}

function idleStockLines(tx: AppDatabase, { lastMovedOnOrBefore, ...scope }: IdleStockFilter) {
  const line = datedStockLines(tx, scope);
  return tx
    .select()
    .from(line)
    .where(
      lastMovedOnOrBefore === null ? undefined : lte(line.packageLastMovedOn, lastMovedOnOrBefore),
    )
    .as('idle_stock_line');
}

/** How many packages are idle, and how many items they hold. */
export async function countIdleStock(tx: AppDatabase, filter: IdleStockFilter) {
  const line = idleStockLines(tx, filter);
  const [counts] = await tx
    .select({ packages: countDistinct(line.packageId), items: countDistinct(line.itemId) })
    .from(line);
  if (counts === undefined) {
    throw new Error(`The idle stock of branch ${filter.branchId} returned no row.`);
  }
  return counts;
}

/** The idle stock by item, variant and lot, longest idle first, then oldest first. */
export async function findIdleStockLines(
  tx: AppDatabase,
  { limit, ...filter }: IdleStockFilter & { readonly limit: number },
) {
  const line = idleStockLines(tx, filter);
  const lastMovedOn = sql<string>`max(${line.packageLastMovedOn})::text`;
  const firstReceivedOn = sql<string>`min(${line.firstReceivedOn})::text`;
  return tx
    .select({
      itemId: sql<string>`${line.itemId}`,
      variantId: sql<string | null>`${line.variantId}`,
      lotId: sql<string | null>`${line.lotId}`,
      packages: countDistinct(line.packageId),
      onHand: sql<string>`sum(${line.onHand})::text`,
      firstReceivedOn,
      lastMovedOn,
    })
    .from(line)
    .groupBy(line.itemId, line.variantId, line.lotId)
    .orderBy(
      asc(lastMovedOn),
      asc(firstReceivedOn),
      asc(line.itemId),
      asc(line.variantId),
      asc(line.lotId),
    )
    .limit(limit);
}
