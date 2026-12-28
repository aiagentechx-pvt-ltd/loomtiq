import { and, asc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { lotResult, resultMeasure, unitResult } from './result-schema';
import type { EarlierRound } from './round-queries';
import { requestKeyOfUnit } from './sample-repository';
import {
  characteristicResult,
  defectRecord,
  inspection,
  inspectionRequest,
  inspectionRequestStockKey,
  inspectionUnit,
  resultVoid,
} from './schema';

export const FINISHED_STATE = 'finished';

/** The inspection of a request of this branch, with the request's version and state. Null when there is none. */
export async function findRunOfRequest(tx: AppDatabase, branchId: string, requestId: string) {
  const [found] = await tx
    .select({
      inspectionId: inspection.id,
      requestId: inspection.requestId,
      requestVersion: inspectionRequest.version,
      requestState: inspectionRequest.state,
      state: inspection.state,
      standardCode: inspection.standardCode,
      standardVersion: inspection.standardVersion,
      methodKey: inspection.methodKey,
      methodVersion: inspection.methodVersion,
      minimumUnits: inspection.minimumUnits,
      paramsSnapshot: inspection.paramsSnapshot,
      samplingSnapshot: inspection.samplingSnapshot,
    })
    .from(inspection)
    .innerJoin(inspectionRequest, eq(inspectionRequest.id, inspection.requestId))
    .where(and(eq(inspection.branchId, branchId), eq(inspection.requestId, requestId)))
    .limit(1);
  return found ?? null;
}

/** The units in the order of their places, each with the lot its request names for it. */
export function findUnitsOfInspection(tx: AppDatabase, inspectionId: string) {
  return tx
    .select({
      id: inspectionUnit.id,
      stockKeyId: inspectionUnit.stockKeyId,
      label: inspectionUnit.label,
      state: inspectionUnit.state,
      quantityValue: inspectionUnit.quantityValue,
      quantityUnit: inspectionUnit.quantityUnit,
      piecesChecked: inspectionUnit.piecesChecked,
      lotCode: inspectionRequestStockKey.lotCode,
    })
    .from(inspectionUnit)
    .leftJoin(inspectionRequestStockKey, requestKeyOfUnit)
    .where(eq(inspectionUnit.inspectionId, inspectionId))
    .orderBy(asc(inspectionUnit.position));
}

/** The units of several inspections, in no order. */
export function findUnitsOfInspections(tx: AppDatabase, inspectionIds: readonly string[]) {
  return tx
    .select({
      id: inspectionUnit.id,
      stockKeyId: inspectionUnit.stockKeyId,
      state: inspectionUnit.state,
    })
    .from(inspectionUnit)
    .where(inArray(inspectionUnit.inspectionId, [...inspectionIds]));
}

/** The measurements and defects of the units that no void row names: two statements however many units. */
export async function findCurrentLinesOfUnits(tx: AppDatabase, unitIds: readonly string[]) {
  const measurements = await tx
    .select({
      lineId: characteristicResult.id,
      unitId: characteristicResult.unitId,
      characteristicCode: characteristicResult.characteristicCode,
      value: characteristicResult.value,
      unit: characteristicResult.unit,
      recordedByName: characteristicResult.recordedByName,
      recordedAt: characteristicResult.createdAt,
    })
    .from(characteristicResult)
    .leftJoin(resultVoid, eq(resultVoid.characteristicResultId, characteristicResult.id))
    .where(and(inArray(characteristicResult.unitId, unitIds), isNull(resultVoid.id)))
    .orderBy(asc(characteristicResult.id));
  const defects = await tx
    .select({
      lineId: defectRecord.id,
      unitId: defectRecord.unitId,
      defectCode: defectRecord.defectCode,
      severityClassCode: defectRecord.severityClass,
      zoneCode: defectRecord.zone,
      alongValue: defectRecord.alongValue,
      alongUnit: defectRecord.alongUnit,
      recordedByName: defectRecord.recordedByName,
      recordedAt: defectRecord.createdAt,
    })
    .from(defectRecord)
    .leftJoin(resultVoid, eq(resultVoid.defectRecordId, defectRecord.id))
    .where(and(inArray(defectRecord.unitId, unitIds), isNull(resultVoid.id)))
    .orderBy(asc(defectRecord.id));
  return { measurements, defects };
}

/** The stored results of the units and of the inspection, with all their measures in one statement. */
export async function findResults(
  tx: AppDatabase,
  inspectionId: string,
  unitIds: readonly string[],
) {
  const unitResults = await tx
    .select({
      id: unitResult.id,
      unitId: unitResult.unitId,
      verdict: unitResult.verdict,
      grade: unitResult.grade,
    })
    .from(unitResult)
    .where(inArray(unitResult.unitId, unitIds));
  const [lot] = await tx
    .select({
      id: lotResult.id,
      verdict: lotResult.verdict,
      grade: lotResult.grade,
      unitsInspected: lotResult.unitsInspected,
    })
    .from(lotResult)
    .where(eq(lotResult.inspectionId, inspectionId))
    .limit(1);
  const owners: SQL[] = [];
  if (unitResults.length > 0) {
    owners.push(
      inArray(
        resultMeasure.unitResultId,
        unitResults.map((result) => result.id),
      ),
    );
  }
  if (lot) {
    owners.push(eq(resultMeasure.lotResultId, lot.id));
  }
  const measures =
    owners.length === 0
      ? []
      : await tx
          .select({
            unitResultId: resultMeasure.unitResultId,
            lotResultId: resultMeasure.lotResultId,
            code: resultMeasure.code,
            value: resultMeasure.value,
            unit: resultMeasure.unit,
            decimals: resultMeasure.decimals,
            limitValue: resultMeasure.limitValue,
          })
          .from(resultMeasure)
          .where(or(...owners))
          .orderBy(asc(resultMeasure.code));
  return { unitResults, lot: lot ?? null, measures };
}

/** Units finished and units in all, for each request that has an inspection; one grouped statement. */
export async function countUnitsOfRequests(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<ReadonlyMap<string, { unitsFinished: number; unitsTotal: number }>> {
  if (requestIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      requestId: inspectionUnit.requestId,
      state: inspectionUnit.state,
      total: sql<number>`count(*)::int`,
    })
    .from(inspectionUnit)
    .where(inArray(inspectionUnit.requestId, requestIds))
    .groupBy(inspectionUnit.requestId, inspectionUnit.state);
  const progress = new Map<string, { unitsFinished: number; unitsTotal: number }>();
  for (const row of rows) {
    const known = progress.get(row.requestId) ?? { unitsFinished: 0, unitsTotal: 0 };
    progress.set(row.requestId, {
      unitsFinished: known.unitsFinished + (row.state === FINISHED_STATE ? row.total : 0),
      unitsTotal: known.unitsTotal + row.total,
    });
  }
  return progress;
}

/** The standard code of each request that has an inspection; one statement. */
export async function findStandardCodesOfRequests(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (requestIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ requestId: inspection.requestId, standardCode: inspection.standardCode })
    .from(inspection)
    .where(inArray(inspection.requestId, requestIds));
  return new Map(rows.map((row) => [row.requestId, row.standardCode]));
}

/** When the lot result of each finished inspection was stored; one statement. */
export async function findLotResultTimes(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<ReadonlyMap<string, Date>> {
  if (requestIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ requestId: inspection.requestId, storedAt: lotResult.createdAt })
    .from(inspection)
    .innerJoin(lotResult, eq(lotResult.inspectionId, inspection.id))
    .where(inArray(inspection.requestId, requestIds));
  return new Map(rows.map((row) => [row.requestId, row.storedAt]));
}

/** The stock keys of the request's inspection whose unit it did not finish. */
export async function findStockKeysWithoutResult(
  tx: AppDatabase,
  requestId: string,
): Promise<readonly string[]> {
  const units = await tx
    .select({ stockKeyId: inspectionUnit.stockKeyId })
    .from(inspectionUnit)
    .innerJoin(inspection, eq(inspection.id, inspectionUnit.inspectionId))
    .where(and(eq(inspection.requestId, requestId), ne(inspectionUnit.state, FINISHED_STATE)));
  return units.map((unit) => unit.stockKeyId);
}

export const FAIL_VERDICT = 'fail';

/** What the stored results of a request say about releasing it. */
export interface RequestVerdicts {
  /** True when the request's lot result has the verdict `fail`. False with no inspection or no lot result. */
  readonly lotFailed: boolean;
  /** The first lot result of the lot's rounds, whatever its verdict; null when the request has none of its own. */
  readonly firstLotResultId: string | null;
  /** The stock keys of the units that failed in any round. Empty with no inspection. */
  readonly failedStockKeyIds: readonly string[];
}

/**
 * The request's own lot result, which covers every round of the lot, and the units that failed in
 * it or in a round before it, each once. Two statements, however many units the request has.
 */
export async function findRequestVerdicts(
  tx: AppDatabase,
  requestId: string,
  earlierRounds: readonly EarlierRound[],
): Promise<RequestVerdicts> {
  const isOfAnyRound = or(
    eq(inspection.requestId, requestId),
    inArray(
      inspection.id,
      earlierRounds.map((round) => round.inspectionId),
    ),
  );
  const lotRows = await tx
    .select({
      id: lotResult.id,
      requestId: inspection.requestId,
      verdict: lotResult.verdict,
    })
    .from(lotResult)
    .innerJoin(inspection, eq(inspection.id, lotResult.inspectionId))
    .where(isOfAnyRound)
    .orderBy(asc(lotResult.id));
  const ownResult = lotRows.find((row) => row.requestId === requestId);
  // Through the inspection, so both joins use an index: inspection_unit has none on request_id.
  const failedUnitRows = await tx
    .selectDistinct({ stockKeyId: inspectionUnit.stockKeyId })
    .from(inspection)
    .innerJoin(inspectionUnit, eq(inspectionUnit.inspectionId, inspection.id))
    .innerJoin(unitResult, eq(unitResult.unitId, inspectionUnit.id))
    .where(and(isOfAnyRound, eq(unitResult.verdict, FAIL_VERDICT)));
  return {
    lotFailed: ownResult?.verdict === FAIL_VERDICT,
    firstLotResultId: ownResult ? (lotRows[0]?.id ?? null) : null,
    failedStockKeyIds: failedUnitRows.map((row) => row.stockKeyId),
  };
}

/** Whether a defect, voided or not, is a line of this unit in this branch. */
export async function hasDefectOfBranch(
  tx: AppDatabase,
  branchId: string,
  { inspectionUnitId, lineId }: { inspectionUnitId: string; lineId: string },
): Promise<boolean> {
  const found = await tx
    .select({ id: defectRecord.id })
    .from(defectRecord)
    .where(
      and(
        eq(defectRecord.id, lineId),
        eq(defectRecord.unitId, inspectionUnitId),
        eq(defectRecord.branchId, branchId),
      ),
    )
    .limit(1);
  return found.length > 0;
}
