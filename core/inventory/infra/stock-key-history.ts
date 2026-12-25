import { and, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { unionAll, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { inboundTypeKeys, repackingTypeKeys } from '../domain/movement-type';
import { balance, movement, movementLine, stockKey } from './schema';

/*
 * What happened to each stock key, without a join. Row-level security makes the planner expect one
 * row of each table; a join then compares every line with every movement, and passed the statement
 * timeout at 5,000 lines (#531).
 *
 * A union by id stands in for the join. Each source fills only its own columns and leaves the
 * others null:
 *
 *   movement_id | stock_key_id | business_date | is_reversed
 *   M1          | null         | 2026-06-14    | false        the movement
 *   M1          | null         | null          | true         its reversal, under the id it reverses
 *   M1          | K7           | null          | false        one end of a line
 *
 * An aggregate over all rows of M1 skips the nulls, so K7 gets the day and knows of the reversal.
 * A new column goes into every source, in the same order, as a typed null where it is not known.
 */

const noId = sql<string | null>`null::uuid`;
const noDate = sql<string | null>`null::date`;
const noQuantity = sql<string | null>`null::numeric`;
const noText = sql<string | null>`null::text`;
const isFalse = sql<boolean>`false`;
const isTrue = sql<boolean>`true`;

function movementEntries(tx: AppDatabase, branchId: string) {
  const movements = tx
    .select({
      movementId: sql<string | null>`${movement.id}`.as('movement_id'),
      stockKeyId: sql<string | null>`${noId}`.as('stock_key_id'),
      isInto: sql<boolean>`${isFalse}`.as('is_into'),
      businessDate: sql<string | null>`${movement.businessDate}`.as('business_date'),
      movementType: sql<string | null>`${movement.movementType}`.as('movement_type'),
      isReversed: sql<boolean>`${isFalse}`.as('is_reversed'),
    })
    .from(movement)
    .where(eq(movement.branchId, branchId));
  const reversals = tx
    .select({
      movementId: sql<string | null>`${movement.reversalOf}`,
      stockKeyId: noId,
      isInto: isFalse,
      businessDate: noDate,
      movementType: noText,
      isReversed: isTrue,
    })
    .from(movement)
    .where(and(eq(movement.branchId, branchId), isNotNull(movement.reversalOf)));
  const lines = (stockKeyId: AnyPgColumn, isInto: SQL<boolean>) =>
    tx
      .select({
        movementId: sql<string | null>`${movementLine.movementId}`,
        stockKeyId: sql<string | null>`${stockKeyId}`,
        isInto,
        businessDate: noDate,
        movementType: noText,
        isReversed: isFalse,
      })
      .from(movementLine)
      .where(eq(movementLine.branchId, branchId));
  return unionAll(
    movements,
    reversals,
    lines(movementLine.toStockKeyId, isTrue),
    lines(movementLine.fromStockKeyId, isFalse),
  ).as('movement_entry');
}

/** Each stock key a movement line names, with the day the line moved it and what that did. */
function movedStockKeys(tx: AppDatabase, branchId: string) {
  const entry = movementEntries(tx, branchId);
  const ofMovement = sql`over (partition by ${entry.movementId})`;
  const moved = tx
    .select({
      stockKeyId: entry.stockKeyId,
      isInto: entry.isInto,
      movedOn: sql<string>`any_value(${entry.businessDate}) ${ofMovement}`.as('line_moved_on'),
      movementType: sql<string>`any_value(${entry.movementType}) ${ofMovement}`.as('line_type'),
      isReversed: sql<boolean>`bool_or(${entry.isReversed}) ${ofMovement}`.as('line_reversed'),
    })
    .from(entry)
    .as('moved_line');
  /** The line goes into the key, by one of these types, and was not reversed. */
  const cameBy = (types: readonly string[]) =>
    and(moved.isInto, sql`not ${moved.isReversed}`, inArray(moved.movementType, [...types]));
  return tx
    .select({
      stockKeyId: moved.stockKeyId,
      movedOn: sql<string | null>`${moved.movedOn}`.as('key_moved_on'),
      cameInOn: sql<
        string | null
      >`case when ${cameBy(inboundTypeKeys)} then ${moved.movedOn} end`.as('key_came_in_on'),
      isRepacked: sql<boolean>`${cameBy(repackingTypeKeys)}`.as('key_repacked'),
    })
    .from(moved)
    .where(isNotNull(moved.stockKeyId))
    .as('moved_stock_key');
}

/** The branch's stock keys, their balances and their moves, under each other by stock key. */
function stockKeyEntries(tx: AppDatabase, branchId: string) {
  const keys = tx
    .select({
      stockKeyId: sql<string | null>`${stockKey.id}`.as('stock_key_id'),
      itemId: sql<string | null>`${stockKey.itemId}`.as('item_id'),
      variantId: sql<string | null>`${stockKey.variantId}`.as('variant_id'),
      lotId: sql<string | null>`${stockKey.lotId}`.as('lot_id'),
      handlingUnitId: sql<string | null>`${stockKey.handlingUnitId}`.as('handling_unit_id'),
      locationId: sql<string | null>`${stockKey.locationId}`.as('location_id'),
      onHand: sql<string | null>`${noQuantity}`.as('on_hand'),
      movedOn: sql<string | null>`${noDate}`.as('moved_on'),
      cameInOn: sql<string | null>`${noDate}`.as('came_in_on'),
      isRepacked: sql<boolean>`${isFalse}`.as('is_repacked'),
    })
    .from(stockKey)
    .where(eq(stockKey.branchId, branchId));
  const noDimensions = {
    itemId: noId,
    variantId: noId,
    lotId: noId,
    handlingUnitId: noId,
    locationId: noId,
  };
  const balances = tx
    .select({
      stockKeyId: sql<string | null>`${balance.stockKeyId}`,
      ...noDimensions,
      onHand: sql<string | null>`${balance.qtyBase}`,
      movedOn: noDate,
      cameInOn: noDate,
      isRepacked: isFalse,
    })
    .from(balance)
    .where(eq(balance.branchId, branchId));
  const moved = movedStockKeys(tx, branchId);
  const movements = tx
    .select({
      stockKeyId: moved.stockKeyId,
      ...noDimensions,
      onHand: noQuantity,
      movedOn: moved.movedOn,
      cameInOn: moved.cameInOn,
      isRepacked: moved.isRepacked,
    })
    .from(moved);
  return unionAll(keys, balances, movements).as('stock_key_entry');
}

/** One row per stock key of the branch: what it is, what is on hand, and what its moves say. */
export function stockKeyHistory(tx: AppDatabase, branchId: string) {
  const entry = stockKeyEntries(tx, branchId);
  return tx
    .select({
      stockKeyId: entry.stockKeyId,
      itemId: sql<string>`any_value(${entry.itemId})`.as('key_item_id'),
      variantId: sql<string | null>`any_value(${entry.variantId})`.as('key_variant_id'),
      lotId: sql<string | null>`any_value(${entry.lotId})`.as('key_lot_id'),
      handlingUnitId: sql<string | null>`any_value(${entry.handlingUnitId})`.as('key_unit_id'),
      locationId: sql<string>`any_value(${entry.locationId})`.as('key_location_id'),
      onHand: sql<string | null>`sum(${entry.onHand})`.as('key_on_hand'),
      lastMovedOn: sql<string | null>`max(${entry.movedOn})`.as('last_moved_on'),
      cameInOn: sql<string | null>`min(${entry.cameInOn})`.as('first_came_in_on'),
      isRepacked: sql<boolean>`bool_or(${entry.isRepacked})`.as('was_repacked'),
    })
    .from(entry)
    .groupBy(entry.stockKeyId)
    .as('stock_key_history');
}
