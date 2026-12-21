import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { handlingUnit } from './handling-unit-schema';
import { itemCopy, itemVariantCopy, location, lot } from './schema';

export interface ScannedVariantRow {
  variantId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  /** The GTIN as master data stores it, which can be shorter than the 14 digits a label carries. */
  gtin: string;
}

export interface ScannedLotRow {
  lotId: string;
  code: string;
  originLotCode: string | null;
  itemId: string;
  itemCode: string;
  itemName: string;
}

export interface ScannedUnitRow {
  handlingUnitId: string;
  code: string;
  typeKey: string;
}

export interface ScannedPlaceRow {
  locationId: string;
  path: string;
}

/**
 * Equal ignoring case, folded in Postgres. It compares a stored folded column and lowers only the
 * term: row-level security will not use an index on `lower(column)` because `lower()` is not
 * leakproof, so the lookup would read every row of the tenant.
 */
function equalsFolded(foldedColumn: AnyPgColumn, term: string): SQL {
  return sql`${foldedColumn} = lower(${term})`;
}

/** Active variants of active items whose stored GTIN is one of `gtins`, with their item. */
export async function findVariantsByGtin(
  tx: AppDatabase,
  gtins: readonly string[],
): Promise<ScannedVariantRow[]> {
  const rows = await tx
    .select({
      variantId: itemVariantCopy.id,
      itemId: itemCopy.id,
      itemCode: itemCopy.code,
      itemName: itemCopy.name,
      gtin: itemVariantCopy.gtin,
    })
    .from(itemVariantCopy)
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, itemVariantCopy.tenantId), eq(itemCopy.id, itemVariantCopy.itemId)),
    )
    .where(
      and(
        inArray(itemVariantCopy.gtin, [...gtins]),
        eq(itemVariantCopy.active, true),
        eq(itemCopy.active, true),
      ),
    )
    .orderBy(asc(itemCopy.code), asc(itemVariantCopy.id));
  return rows.flatMap(({ gtin, ...row }) => (gtin === null ? [] : [{ ...row, gtin }]));
}

const lotColumns = {
  lotId: lot.id,
  code: lot.code,
  originLotCode: lot.originLotCode,
  itemId: itemCopy.id,
  itemCode: itemCopy.code,
  itemName: itemCopy.name,
};

/** The lots of the given items whose code is exactly `code` (a GS1 batch keeps its case). */
export function findLotsOfItems(
  tx: AppDatabase,
  input: { itemIds: readonly string[]; code: string },
): Promise<ScannedLotRow[]> {
  return tx
    .select(lotColumns)
    .from(lot)
    .innerJoin(itemCopy, and(eq(itemCopy.tenantId, lot.tenantId), eq(itemCopy.id, lot.itemId)))
    .where(and(inArray(lot.itemId, [...input.itemIds]), eq(lot.code, input.code)))
    .orderBy(asc(itemCopy.code), asc(lot.id));
}

/** Lots of any active item whose code equals the scan, ignoring case. */
export function findLotsByCode(tx: AppDatabase, scanned: string): Promise<ScannedLotRow[]> {
  return tx
    .select(lotColumns)
    .from(lot)
    .innerJoin(itemCopy, and(eq(itemCopy.tenantId, lot.tenantId), eq(itemCopy.id, lot.itemId)))
    .where(and(equalsFolded(lot.codeFolded, scanned), eq(itemCopy.active, true)))
    .orderBy(asc(itemCopy.code), asc(lot.id));
}

const unitColumns = {
  handlingUnitId: handlingUnit.id,
  code: handlingUnit.code,
  typeKey: handlingUnit.typeKey,
};

/** Handling units of the given branches whose code equals the scan, ignoring case. */
export function findUnitsByCode(
  tx: AppDatabase,
  input: { scanned: string; branchIds: readonly string[] },
): Promise<ScannedUnitRow[]> {
  return tx
    .select(unitColumns)
    .from(handlingUnit)
    .where(
      and(
        equalsFolded(handlingUnit.codeFolded, input.scanned),
        inArray(handlingUnit.branchId, [...input.branchIds]),
      ),
    )
    .orderBy(asc(handlingUnit.code), asc(handlingUnit.id));
}

/** Handling units of the given branches whose code is exactly the SSCC scanned. */
export function findUnitsBySscc(
  tx: AppDatabase,
  input: { sscc: string; branchIds: readonly string[] },
): Promise<ScannedUnitRow[]> {
  return tx
    .select(unitColumns)
    .from(handlingUnit)
    .where(
      and(eq(handlingUnit.code, input.sscc), inArray(handlingUnit.branchId, [...input.branchIds])),
    )
    .orderBy(asc(handlingUnit.code), asc(handlingUnit.id));
}

/** Active places in scope whose path equals the scan, ignoring case. */
export function findPlacesByPath(tx: AppDatabase, scanned: string): Promise<ScannedPlaceRow[]> {
  return tx
    .select({ locationId: location.id, path: location.path })
    .from(location)
    .where(and(equalsFolded(location.pathFolded, scanned), eq(location.active, true)))
    .orderBy(asc(location.path), asc(location.id));
}
