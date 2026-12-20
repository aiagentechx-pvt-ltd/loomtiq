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

/** Equal ignoring case, so an index on `lower(column)` can serve it. */
function equalsIgnoringCase(column: AnyPgColumn, term: string): SQL {
  return sql`lower(${column}) = ${term.toLowerCase()}`;
}

/** Variants whose GTIN is exactly the one scanned, with their item. */
export function findVariantsByGtin(tx: AppDatabase, gtin: string): Promise<ScannedVariantRow[]> {
  return tx
    .select({
      variantId: itemVariantCopy.id,
      itemId: itemCopy.id,
      itemCode: itemCopy.code,
      itemName: itemCopy.name,
    })
    .from(itemVariantCopy)
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, itemVariantCopy.tenantId), eq(itemCopy.id, itemVariantCopy.itemId)),
    )
    .where(eq(itemVariantCopy.gtin, gtin))
    .orderBy(asc(itemCopy.code), asc(itemVariantCopy.id));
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

/** Lots of any item whose code equals the scan, ignoring case. */
export function findLotsByCode(tx: AppDatabase, scanned: string): Promise<ScannedLotRow[]> {
  return tx
    .select(lotColumns)
    .from(lot)
    .innerJoin(itemCopy, and(eq(itemCopy.tenantId, lot.tenantId), eq(itemCopy.id, lot.itemId)))
    .where(equalsIgnoringCase(lot.code, scanned))
    .orderBy(asc(itemCopy.code), asc(lot.id));
}

const unitColumns = {
  handlingUnitId: handlingUnit.id,
  code: handlingUnit.code,
  typeKey: handlingUnit.typeKey,
};

/** Handling units whose code equals the scan, ignoring case. */
export function findUnitsByCode(tx: AppDatabase, scanned: string): Promise<ScannedUnitRow[]> {
  return tx
    .select(unitColumns)
    .from(handlingUnit)
    .where(equalsIgnoringCase(handlingUnit.code, scanned))
    .orderBy(asc(handlingUnit.code), asc(handlingUnit.id));
}

/** Handling units whose code is exactly the SSCC scanned. */
export function findUnitsBySscc(tx: AppDatabase, sscc: string): Promise<ScannedUnitRow[]> {
  return tx
    .select(unitColumns)
    .from(handlingUnit)
    .where(eq(handlingUnit.code, sscc))
    .orderBy(asc(handlingUnit.code), asc(handlingUnit.id));
}

/** Places in scope whose path equals the scan, ignoring case. */
export function findPlacesByPath(tx: AppDatabase, scanned: string): Promise<ScannedPlaceRow[]> {
  return tx
    .select({ locationId: location.id, path: location.path })
    .from(location)
    .where(equalsIgnoringCase(location.path, scanned))
    .orderBy(asc(location.path), asc(location.id));
}
