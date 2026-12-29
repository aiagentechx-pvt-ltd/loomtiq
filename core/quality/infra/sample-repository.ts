import { and, asc, eq, inArray } from 'drizzle-orm';
import type { SampleOrigin } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import {
  inspection,
  inspectionRequestStockKey,
  inspectionSampleUnit,
  inspectionUnit,
} from './schema';

/** A unit that joins the sample, and why. */
export interface JoiningUnit {
  readonly inspectionUnitId: string;
  readonly origin: SampleOrigin;
  readonly lotCode: string | null;
}

/** The inspection the units belong to, the branch that owns it, and the units. */
export interface UnitsToJoin {
  readonly inspectionId: string;
  readonly branchId: string;
  readonly units: readonly JoiningUnit[];
}

/** A stored `joined` row. */
export interface JoinedRow {
  readonly id: string;
  readonly inspectionUnitId: string;
  readonly origin: SampleOrigin | null;
}

/**
 * One multi-row insert; the stamp sets tenant, audit columns and version 1. A unit that has joined
 * already, in another transaction too, is left as it is. Returns the rows that were stored.
 */
export async function insertJoiningUnits(
  tx: AppDatabase,
  stamp: WriteStamp,
  { inspectionId, branchId, units }: UnitsToJoin,
): Promise<readonly JoinedRow[]> {
  if (units.length === 0) {
    return [];
  }
  return tx
    .insert(inspectionSampleUnit)
    .values(
      units.map((unit) => ({
        ...unit,
        inspectionId,
        branchId,
        entry: 'joined' as const,
        ...stampInsert(stamp),
      })),
    )
    .onConflictDoNothing()
    .returning({
      id: inspectionSampleUnit.id,
      inspectionUnitId: inspectionSampleUnit.inspectionUnitId,
      origin: inspectionSampleUnit.origin,
    });
}

/** A unit taken out of the sample, with the reason and who took it out. */
export interface UnitTakenOut {
  readonly id: string;
  readonly inspectionId: string;
  readonly branchId: string;
  readonly inspectionUnitId: string;
  readonly lotCode: string | null;
  readonly reasonCode: string;
  readonly removedByName: string;
}

/** Append-only: the unit's `joined` row stays. */
export async function insertUnitTakenOut(
  tx: AppDatabase,
  stamp: WriteStamp,
  row: UnitTakenOut,
): Promise<void> {
  await tx
    .insert(inspectionSampleUnit)
    .values({ ...row, entry: 'taken_out', ...stampInsert(stamp) });
}

/** A row of an inspection's sample: a unit that joined, or one that was taken out. */
export type SampleRow = Awaited<ReturnType<typeof findSampleRows>>[number];

export async function findSampleRows(tx: AppDatabase, inspectionId: string) {
  return tx
    .select({
      inspectionUnitId: inspectionSampleUnit.inspectionUnitId,
      entry: inspectionSampleUnit.entry,
      origin: inspectionSampleUnit.origin,
      lotCode: inspectionSampleUnit.lotCode,
      reasonCode: inspectionSampleUnit.reasonCode,
      removedByName: inspectionSampleUnit.removedByName,
      recordedAt: inspectionSampleUnit.createdAt,
    })
    .from(inspectionSampleUnit)
    .where(eq(inspectionSampleUnit.inspectionId, inspectionId));
}

/** The entries of one unit in the sample: none, `joined`, or `joined` and `taken_out`. */
export async function findSampleEntriesOfUnit(
  tx: AppDatabase,
  unitId: string,
): Promise<readonly SampleRow['entry'][]> {
  const rows = await tx
    .select({ entry: inspectionSampleUnit.entry })
    .from(inspectionSampleUnit)
    .where(eq(inspectionSampleUnit.inspectionUnitId, unitId));
  return rows.map((row) => row.entry);
}

/** An inspection whose sample is about to change. */
export interface InspectionToSample {
  readonly id: string;
  readonly requestId: string;
  readonly state: string;
  readonly samplingSnapshot: string | null;
}

/** Locks the inspection row of a unit, without the unit's own; null when the branch has no such unit. */
export async function lockInspectionOfUnit(
  tx: AppDatabase,
  { unitId, branchId }: { unitId: string; branchId: string },
): Promise<InspectionToSample | null> {
  const inspectionOfUnit = tx
    .select({ id: inspectionUnit.inspectionId })
    .from(inspectionUnit)
    .where(and(eq(inspectionUnit.id, unitId), eq(inspectionUnit.branchId, branchId)));
  const [found] = await tx
    .select({
      id: inspection.id,
      requestId: inspection.requestId,
      state: inspection.state,
      samplingSnapshot: inspection.samplingSnapshot,
    })
    .from(inspection)
    .where(inArray(inspection.id, inspectionOfUnit))
    .limit(1)
    .for('update');
  return found ?? null;
}

/** Joins a unit to the stock key row of its request, which names its lot. */
export const requestKeyOfUnit = and(
  eq(inspectionRequestStockKey.requestId, inspectionUnit.requestId),
  eq(inspectionRequestStockKey.stockKeyId, inspectionUnit.stockKeyId),
);

/** The lot the request names for a unit; null when it names none. */
export async function findLotOfUnit(tx: AppDatabase, unitId: string): Promise<string | null> {
  const [found] = await tx
    .select({ lotCode: inspectionRequestStockKey.lotCode })
    .from(inspectionUnit)
    .innerJoin(inspectionRequestStockKey, requestKeyOfUnit)
    .where(eq(inspectionUnit.id, unitId))
    .limit(1);
  return found?.lotCode ?? null;
}

/** Every unit of an inspection with the lot its request names for it, in the order of their places. */
export async function findUnitsWithLot(tx: AppDatabase, inspectionId: string) {
  return tx
    .select({
      id: inspectionUnit.id,
      stockKeyId: inspectionUnit.stockKeyId,
      position: inspectionUnit.position,
      label: inspectionUnit.label,
      lotCode: inspectionRequestStockKey.lotCode,
    })
    .from(inspectionUnit)
    .leftJoin(inspectionRequestStockKey, requestKeyOfUnit)
    .where(eq(inspectionUnit.inspectionId, inspectionId))
    .orderBy(asc(inspectionUnit.position));
}
