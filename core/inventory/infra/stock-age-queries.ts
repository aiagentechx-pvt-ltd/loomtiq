import { and, asc, countDistinct, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { alias, unionAll } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { stockLinePlaceTypes } from './measure-queries';
import { balance, itemCopy, location, movement, movementLine, stockKey } from './schema';

/** They bring stock in from outside. Every other type moves stock that is already here. */
const inboundTypes = ['receipt', 'opening_balance', 'production', 'adjustment'];

/** They change the handling unit of stock. */
const repackingTypes = ['pack', 'unpack'];

const reversal = alias(movement, 'reversal');

const isMovementOfLine = and(
  eq(movement.tenantId, movementLine.tenantId),
  eq(movement.id, movementLine.movementId),
);

/** At most one reversal points at a movement, so this never doubles a line. */
const isReversalOfMovement = and(
  eq(reversal.tenantId, movement.tenantId),
  eq(reversal.branchId, movement.branchId),
  eq(reversal.reversalOf, movement.id),
);

/** What is known of each stock key, in rows still to be added up: its balances and its movements. */
function stockEvents(tx: AppDatabase, branchId: string) {
  const balances = tx
    .select({
      stockKeyId: sql<string>`${balance.stockKeyId}`.as('stock_key_id'),
      onHand: sql<string | null>`${balance.qtyBase}`.as('on_hand'),
      movedOn: sql<string | null>`null::date`.as('moved_on'),
      cameInOn: sql<string | null>`null::date`.as('came_in_on'),
      isRepacked: sql<boolean>`false`.as('is_repacked'),
    })
    .from(balance)
    .where(eq(balance.branchId, branchId));
  const movedIn = tx
    .select({
      stockKeyId: sql<string>`${movementLine.toStockKeyId}`.as('stock_key_id'),
      onHand: sql<string | null>`null::numeric`.as('on_hand'),
      movedOn: sql<string | null>`${movement.businessDate}`.as('moved_on'),
      cameInOn: sql<string | null>`case
        when ${inArray(movement.movementType, inboundTypes)} and ${reversal.id} is null
        then ${movement.businessDate}
      end`.as('came_in_on'),
      isRepacked:
        sql<boolean>`${inArray(movement.movementType, repackingTypes)} and ${reversal.id} is null`.as(
          'is_repacked',
        ),
    })
    .from(movementLine)
    .innerJoin(movement, isMovementOfLine)
    .leftJoin(reversal, isReversalOfMovement)
    .where(eq(movementLine.branchId, branchId));
  const movedOut = tx
    .select({
      stockKeyId: sql<string>`${movementLine.fromStockKeyId}`.as('stock_key_id'),
      onHand: sql<string | null>`null::numeric`.as('on_hand'),
      movedOn: sql<string | null>`${movement.businessDate}`.as('moved_on'),
      cameInOn: sql<string | null>`null::date`.as('came_in_on'),
      isRepacked: sql<boolean>`false`.as('is_repacked'),
    })
    .from(movementLine)
    .innerJoin(movement, isMovementOfLine)
    .where(eq(movementLine.branchId, branchId));
  return unionAll(balances, movedIn, movedOut).as('stock_event');
}

/** One row per stock key of the branch that ever held or moved stock. */
function stockKeyHistory(tx: AppDatabase, branchId: string) {
  const event = stockEvents(tx, branchId);
  return tx
    .select({
      stockKeyId: event.stockKeyId,
      onHand: sql<string | null>`sum(${event.onHand})`.as('on_hand_total'),
      lastMovedOn: sql<string | null>`max(${event.movedOn})`.as('last_moved_on'),
      cameInOn: sql<string | null>`min(${event.cameInOn})`.as('first_came_in_on'),
      isRepacked: sql<boolean>`bool_or(${event.isRepacked})`.as('was_repacked'),
    })
    .from(event)
    .groupBy(event.stockKeyId)
    .as('stock_key_history');
}

/**
 * Every stock key with the day its stock first came in. Put-away, a new status and a return from
 * production give stock another key, so the day is looked up over all keys of the same item,
 * variant, lot and handling unit. Packing changes the unit too: then it is the first day of the
 * item, variant and lot.
 */
function datedStockKeys(tx: AppDatabase, branchId: string) {
  const history = stockKeyHistory(tx, branchId);
  const sameLot = sql`${stockKey.itemId}, ${stockKey.variantId}, ${stockKey.lotId}`;
  const sameUnit = sql`${sameLot}, ${stockKey.handlingUnitId}`;
  // A line of an inbound type may also go out, to a virtual place: that brings nothing in.
  const cameInOn = sql`${history.cameInOn}) filter (where ${inArray(location.locationType, [...physicalLocationTypes])}`;
  return tx
    .select({
      packageId: sql<string>`coalesce(${stockKey.handlingUnitId}, ${stockKey.id})`.as('package_id'),
      itemId: stockKey.itemId,
      variantId: stockKey.variantId,
      lotId: stockKey.lotId,
      locationType: location.locationType,
      onHand: history.onHand,
      lastMovedOn: history.lastMovedOn,
      firstReceivedOn: sql<string>`case
        when bool_or(${history.isRepacked}) over (partition by ${sameUnit})
        then min(${cameInOn}) over (partition by ${sameLot})
        else min(${cameInOn}) over (partition by ${sameUnit})
      end`.as('first_received_on'),
    })
    .from(history)
    .innerJoin(stockKey, eq(stockKey.id, history.stockKeyId))
    .innerJoin(location, eq(location.id, stockKey.locationId))
    .as('dated_stock_key');
}

/** The branch's stock lines now, outside production, each with its first and its last day. */
function datedStockLines(tx: AppDatabase, branchId: string) {
  const key = datedStockKeys(tx, branchId);
  return tx
    .select({
      packageId: key.packageId,
      itemId: key.itemId,
      variantId: key.variantId,
      lotId: key.lotId,
      onHand: key.onHand,
      firstReceivedOn: key.firstReceivedOn,
      lastMovedOn: key.lastMovedOn,
      packageLastMovedOn:
        sql<string>`max(${key.lastMovedOn}) over (partition by ${key.packageId})`.as(
          'package_last_moved_on',
        ),
    })
    .from(key)
    .where(and(gt(key.onHand, '0'), inArray(key.locationType, stockLinePlaceTypes)))
    .as('dated_stock_line');
}

/** How many packages first came in on each day. A package is as old as its oldest stock. */
export async function countPackagesByFirstReceipt(tx: AppDatabase, branchId: string) {
  const line = datedStockLines(tx, branchId);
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
      packages: sql<number>`count(*)::int`.mapWith(Number),
    })
    .from(stockPackage)
    .groupBy(stockPackage.firstReceivedOn);
}

/** What the branch has in stock, per base unit. */
export async function sumStockByBaseUnit(tx: AppDatabase, branchId: string) {
  const line = datedStockLines(tx, branchId);
  return tx
    .select({ baseUnitId: itemCopy.baseUnitId, onHand: sql<string>`sum(${line.onHand})::text` })
    .from(line)
    .innerJoin(itemCopy, eq(itemCopy.id, line.itemId))
    .groupBy(itemCopy.baseUnitId);
}

interface IdleStockFilter {
  readonly branchId: string;
  /** The last day a package moved to count as idle. Null: every package counts. */
  readonly lastMovedBy: string | null;
}

/** How many packages did not move since the day, and how many items they hold. */
export async function countIdleStock(tx: AppDatabase, { branchId, lastMovedBy }: IdleStockFilter) {
  const line = datedStockLines(tx, branchId);
  const [counts] = await tx
    .select({
      packages: countDistinct(line.packageId),
      items: countDistinct(line.itemId),
    })
    .from(line)
    .where(lastMovedBy === null ? undefined : lte(line.packageLastMovedOn, lastMovedBy));
  if (counts === undefined) {
    throw new Error(`The idle stock of branch ${branchId} returned no row.`);
  }
  return counts;
}

/** The idle stock by item, variant and lot, longest idle first, then oldest first. */
export async function findIdleStockLines(
  tx: AppDatabase,
  { branchId, lastMovedBy, limit }: IdleStockFilter & { readonly limit: number },
) {
  const line = datedStockLines(tx, branchId);
  const lastMovedOn = sql<string>`max(${line.lastMovedOn})::text`;
  const firstReceivedOn = sql<string>`min(${line.firstReceivedOn})::text`;
  return tx
    .select({
      itemId: line.itemId,
      variantId: line.variantId,
      lotId: line.lotId,
      packages: countDistinct(line.packageId),
      onHand: sql<string>`sum(${line.onHand})::text`,
      firstReceivedOn,
      lastMovedOn,
    })
    .from(line)
    .where(lastMovedBy === null ? undefined : lte(line.packageLastMovedOn, lastMovedBy))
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
