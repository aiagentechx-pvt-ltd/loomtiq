import { and, eq, inArray, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { handlingUnit } from './handling-unit-schema';
import type { HandlingUnitNode } from './handling-unit-repository';
import { placeRule } from './place-rule-schema';
import { balance, location, stockKey } from './schema';
import { stockCountLocation } from './stock-count-schema';

const STORAGE_PLACE = 'storage';

/** An active leaf storage place that no open count freezes. */
export interface CandidatePlaceRow {
  readonly id: string;
  readonly branchId: string;
  readonly code: string;
  readonly path: string;
}

/** A stock key that holds stock (its on-hand is not zero) at a place, loose or in a unit. */
export interface StockedKeyRow {
  readonly locationId: string;
  readonly handlingUnitId: string | null;
}

/** A status that stock inside a handling unit has. */
export interface UnitStatusRow {
  readonly handlingUnitId: string;
  readonly status: string;
}

export interface BranchRuleRow {
  readonly branchId: string;
  readonly path: string;
  readonly zoneKey: string | null;
  readonly capacityUnits: number | null;
}

/**
 * The places a unit may be suggested, in one statement: active, storage, with no active place
 * under them, and in no open count's freezing places (read from `stock_count_location`, so an
 * empty frozen place is skipped too).
 */
export async function findCandidatePlaces(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<CandidatePlaceRow[]> {
  if (branchIds.length === 0) {
    return [];
  }
  const child = alias(location, 'child_place');
  const rows = await tx
    .select({
      id: location.id,
      branchId: location.branchId,
      code: location.code,
      path: location.path,
    })
    .from(location)
    .where(
      and(
        inArray(location.branchId, [...branchIds]),
        eq(location.locationType, STORAGE_PLACE),
        eq(location.active, true),
        notExists(
          tx
            .select({ id: child.id })
            .from(child)
            .where(and(eq(child.parentId, location.id), eq(child.active, true))),
        ),
        notExists(
          tx
            .select({ id: stockCountLocation.id })
            .from(stockCountLocation)
            .where(
              and(
                eq(stockCountLocation.locationId, location.id),
                eq(stockCountLocation.freezing, true),
              ),
            ),
        ),
      ),
    );
  return rows.flatMap((row) => (row.branchId === null ? [] : [{ ...row, branchId: row.branchId }]));
}

/** Every rule of these branches with its place's path, in one statement (a branch holds at most 2,000). */
export function findRulesOfBranches(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<BranchRuleRow[]> {
  if (branchIds.length === 0) {
    return Promise.resolve([]);
  }
  return tx
    .select({
      branchId: placeRule.branchId,
      path: location.path,
      zoneKey: placeRule.zoneKey,
      capacityUnits: placeRule.capacityUnits,
    })
    .from(placeRule)
    .innerJoin(location, eq(location.id, placeRule.locationId))
    .where(inArray(placeRule.branchId, [...branchIds]));
}

/**
 * The stock keys that hold stock at the places, one row per key. A negative on-hand still
 * occupies the place, as it does on the rack read.
 */
export function findStockedKeysAtPlaces(
  tx: AppDatabase,
  placeIds: readonly string[],
): Promise<StockedKeyRow[]> {
  if (placeIds.length === 0) {
    return Promise.resolve([]);
  }
  return tx
    .select({ locationId: stockKey.locationId, handlingUnitId: stockKey.handlingUnitId })
    .from(balance)
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, balance.tenantId), eq(stockKey.id, balance.stockKeyId)),
    )
    .where(inArray(stockKey.locationId, [...placeIds]))
    .groupBy(stockKey.id, stockKey.locationId, stockKey.handlingUnitId)
    .having(sql`sum(${balance.qtyBase}) <> 0`);
}

/** The statuses of the stock held directly in these units, one row per key. */
export function findStatusesInUnits(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<UnitStatusRow[]> {
  if (handlingUnitIds.length === 0) {
    return Promise.resolve([]);
  }
  return tx
    .select({ handlingUnitId: stockKey.handlingUnitId, status: stockKey.status })
    .from(balance)
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, balance.tenantId), eq(stockKey.id, balance.stockKeyId)),
    )
    .where(inArray(stockKey.handlingUnitId, [...handlingUnitIds]))
    .groupBy(stockKey.id, stockKey.handlingUnitId, stockKey.status)
    .having(sql`sum(${balance.qtyBase}) <> 0`)
    .then((rows) =>
      rows.flatMap((row) =>
        row.handlingUnitId === null
          ? []
          : [{ handlingUnitId: row.handlingUnitId, status: row.status }],
      ),
    );
}

/**
 * The asked units that sit in the caller's branches, in one statement. Row-level security does not
 * scope handling units by branch, so the branch filter is here, as in the scan resolver.
 */
export async function findUnitsInBranches(
  tx: AppDatabase,
  input: { readonly handlingUnitIds: readonly string[]; readonly branchIds: readonly string[] },
): Promise<Map<string, HandlingUnitNode>> {
  if (input.handlingUnitIds.length === 0 || input.branchIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      id: handlingUnit.id,
      branchId: handlingUnit.branchId,
      code: handlingUnit.code,
      typeKey: handlingUnit.typeKey,
      parentHandlingUnitId: handlingUnit.parentHandlingUnitId,
    })
    .from(handlingUnit)
    .where(
      and(
        inArray(handlingUnit.id, [...input.handlingUnitIds]),
        inArray(handlingUnit.branchId, [...input.branchIds]),
      ),
    );
  return new Map(rows.map((row) => [row.id, row]));
}
