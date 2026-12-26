import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import {
  characteristicResult,
  defectRecord,
  inspection,
  inspectionUnit,
  resultVoid,
} from './schema';
import { lotResult, resultMeasure, unitResult } from './result-schema';

/** A figure of a result, with the decimals to show it and the limit it was judged against. */
export interface NewResultMeasure {
  readonly code: string;
  readonly value: string;
  readonly decimals: number;
  readonly limitValue: string | null;
}

export interface NewUnitResult {
  readonly id: string;
  readonly branchId: string;
  readonly unitId: string;
  readonly verdict: string;
  readonly grade: string | null;
  readonly finishedByName: string;
  readonly measures: readonly NewResultMeasure[];
}

export interface NewLotResult {
  readonly id: string;
  readonly branchId: string;
  readonly inspectionId: string;
  readonly verdict: string;
  readonly grade: string | null;
  readonly unitsInspected: number;
  readonly finishedByName: string;
  readonly measures: readonly NewResultMeasure[];
}

export interface InspectionToScore {
  readonly id: string;
  readonly branchId: string;
  readonly version: number;
  readonly state: string;
  readonly standardCode: string;
  readonly methodKey: string;
  readonly methodVersion: number;
  readonly minimumUnits: number;
  readonly paramsSnapshot: string;
  readonly samplingSnapshot: string | null;
}

export interface UnitOfInspection {
  readonly id: string;
  readonly label: string;
  readonly state: string;
  /** Null until the unit is finished, and always unless the plan counts pieces. */
  readonly piecesChecked: number | null;
  readonly hasCurrentLines: boolean;
}

export interface StoredUnitScore {
  readonly verdict: string;
  readonly grade: string | null;
  readonly measures: readonly { code: string; value: string; limitValue: string | null }[];
}

const inspectionToScoreColumns = {
  id: inspection.id,
  branchId: inspection.branchId,
  version: inspection.version,
  state: inspection.state,
  standardCode: inspection.standardCode,
  methodKey: inspection.methodKey,
  methodVersion: inspection.methodVersion,
  minimumUnits: inspection.minimumUnits,
  paramsSnapshot: inspection.paramsSnapshot,
  samplingSnapshot: inspection.samplingSnapshot,
};

export async function findInspectionToScore(
  tx: AppDatabase,
  inspectionId: string,
): Promise<InspectionToScore | null> {
  const [found] = await tx
    .select(inspectionToScoreColumns)
    .from(inspection)
    .where(eq(inspection.id, inspectionId))
    .limit(1);
  return found ?? null;
}

/** Locks the inspection row of a request until the transaction ends. */
export async function lockInspectionOfRequest(
  tx: AppDatabase,
  requestId: string,
): Promise<InspectionToScore | null> {
  const [found] = await tx
    .select(inspectionToScoreColumns)
    .from(inspection)
    .where(eq(inspection.requestId, requestId))
    .limit(1)
    .for('update');
  return found ?? null;
}

/** The unit's measurements and defects that no void row names. */
export async function findCurrentLines(tx: AppDatabase, unitId: string) {
  const measurements = await tx
    .select({
      characteristicCode: characteristicResult.characteristicCode,
      value: characteristicResult.value,
      unit: characteristicResult.unit,
    })
    .from(characteristicResult)
    .leftJoin(resultVoid, eq(resultVoid.characteristicResultId, characteristicResult.id))
    .where(and(eq(characteristicResult.unitId, unitId), isNull(resultVoid.id)));
  const defects = await tx
    .select({
      defectCode: defectRecord.defectCode,
      severityClassCode: defectRecord.severityClass,
      zoneCode: defectRecord.zone,
    })
    .from(defectRecord)
    .leftJoin(resultVoid, eq(resultVoid.defectRecordId, defectRecord.id))
    .where(and(eq(defectRecord.unitId, unitId), isNull(resultVoid.id)));
  return { measurements, defects };
}

/**
 * Locks every unit of the inspection, in position order, so no capture lands on a unit while the
 * lot is finished; then says which units hold a current line. The lock lets a finishing unit add
 * sample rows for other units, so it never waits for this transaction.
 */
export async function lockUnitsOfInspection(
  tx: AppDatabase,
  inspectionId: string,
): Promise<readonly UnitOfInspection[]> {
  const units = await tx
    .select({
      id: inspectionUnit.id,
      label: inspectionUnit.label,
      state: inspectionUnit.state,
      piecesChecked: inspectionUnit.piecesChecked,
    })
    .from(inspectionUnit)
    .where(eq(inspectionUnit.inspectionId, inspectionId))
    .orderBy(asc(inspectionUnit.position))
    .for('no key update');
  const unitIds = units.map((unit) => unit.id);
  if (unitIds.length === 0) {
    return [];
  }
  const measured = await tx
    .select({ unitId: characteristicResult.unitId })
    .from(characteristicResult)
    .leftJoin(resultVoid, eq(resultVoid.characteristicResultId, characteristicResult.id))
    .where(and(inArray(characteristicResult.unitId, unitIds), isNull(resultVoid.id)));
  const defective = await tx
    .select({ unitId: defectRecord.unitId })
    .from(defectRecord)
    .leftJoin(resultVoid, eq(resultVoid.defectRecordId, defectRecord.id))
    .where(and(inArray(defectRecord.unitId, unitIds), isNull(resultVoid.id)));
  const withLines = new Set([...measured, ...defective].map((line) => line.unitId));
  return units.map((unit) => ({ ...unit, hasCurrentLines: withLines.has(unit.id) }));
}

/** How many units of the inspection failed, as this transaction sees them. */
export async function countFailedUnits(tx: AppDatabase, inspectionId: string): Promise<number> {
  const [failed] = await tx
    .select({ units: count() })
    .from(unitResult)
    .innerJoin(inspectionUnit, eq(inspectionUnit.id, unitResult.unitId))
    .where(and(eq(inspectionUnit.inspectionId, inspectionId), eq(unitResult.verdict, 'fail')));
  return failed?.units ?? 0;
}

/**
 * The stored scores of the finished units of these inspections, figures as the method returned them.
 * By stock key, so that the order does not depend on the round a unit was inspected in.
 */
export async function findStoredUnitScores(
  tx: AppDatabase,
  inspectionIds: readonly string[],
): Promise<readonly StoredUnitScore[]> {
  const results = await tx
    .select({
      id: unitResult.id,
      verdict: unitResult.verdict,
      grade: unitResult.grade,
    })
    .from(unitResult)
    .innerJoin(inspectionUnit, eq(inspectionUnit.id, unitResult.unitId))
    .where(inArray(inspectionUnit.inspectionId, [...inspectionIds]))
    .orderBy(asc(inspectionUnit.stockKeyId));
  if (results.length === 0) {
    return [];
  }
  const measures = await tx
    .select({
      unitResultId: resultMeasure.unitResultId,
      code: resultMeasure.code,
      value: resultMeasure.value,
      limitValue: resultMeasure.limitValue,
    })
    .from(resultMeasure)
    .where(
      inArray(
        resultMeasure.unitResultId,
        results.map((result) => result.id),
      ),
    );
  return results.map(({ id, ...score }) => ({
    ...score,
    measures: measures.filter((measure) => measure.unitResultId === id),
  }));
}

/** Append-only inserts: the result, then its measures. */
export async function insertUnitResult(
  tx: AppDatabase,
  stamp: WriteStamp,
  { measures, ...result }: NewUnitResult,
): Promise<void> {
  await tx.insert(unitResult).values({ ...result, ...stampInsert(stamp) });
  await insertMeasures(tx, stamp, {
    branchId: result.branchId,
    owner: { unitResultId: result.id },
    measures,
  });
}

export async function insertLotResult(
  tx: AppDatabase,
  stamp: WriteStamp,
  { measures, ...result }: NewLotResult,
): Promise<void> {
  await tx.insert(lotResult).values({ ...result, ...stampInsert(stamp) });
  await insertMeasures(tx, stamp, {
    branchId: result.branchId,
    owner: { lotResultId: result.id },
    measures,
  });
}

async function insertMeasures(
  tx: AppDatabase,
  stamp: WriteStamp,
  rows: {
    branchId: string;
    owner: { unitResultId: string } | { lotResultId: string };
    measures: readonly NewResultMeasure[];
  },
): Promise<void> {
  if (rows.measures.length === 0) {
    return;
  }
  await tx.insert(resultMeasure).values(
    rows.measures.map((measure) => ({
      ...measure,
      ...rows.owner,
      branchId: rows.branchId,
      ...stampInsert(stamp),
    })),
  );
}

/** Marks the unit finished. The stamp carries the new version. False when the stored version moved on. */
export async function markUnitFinished(
  tx: AppDatabase,
  unit: { id: string; version: number; piecesChecked: number | null },
  stamp: WriteStamp,
): Promise<boolean> {
  const changed = await tx
    .update(inspectionUnit)
    .set({ state: 'finished', piecesChecked: unit.piecesChecked, ...stampUpdate(stamp) })
    .where(and(eq(inspectionUnit.id, unit.id), eq(inspectionUnit.version, unit.version)))
    .returning({ id: inspectionUnit.id });
  return changed.length === 1;
}

/** Marks the inspection finished. The stamp carries the new version. False when the stored version moved on. */
export async function markInspectionFinished(
  tx: AppDatabase,
  run: { id: string; version: number },
  stamp: WriteStamp,
): Promise<boolean> {
  const changed = await tx
    .update(inspection)
    .set({ state: 'finished', ...stampUpdate(stamp) })
    .where(and(eq(inspection.id, run.id), eq(inspection.version, run.version)))
    .returning({ id: inspection.id });
  return changed.length === 1;
}
