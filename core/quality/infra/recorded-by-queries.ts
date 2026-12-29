import { and, eq, inArray } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { lotResult, unitResult } from './result-schema';
import { characteristicResult, defectRecord, inspectionUnit, resultVoid } from './schema';

/**
 * Whether a person recorded anything of these inspections: a measurement or a defect, the void of
 * one, or the finish of a unit or of an inspection. Two statements, however many units there are.
 */
export async function hasRecordedResults(
  tx: AppDatabase,
  userId: string,
  inspectionIds: readonly string[],
): Promise<boolean> {
  const units = await tx
    .select({ id: inspectionUnit.id })
    .from(inspectionUnit)
    .where(inArray(inspectionUnit.inspectionId, [...inspectionIds]));
  const unitIds = units.map((unit) => unit.id);
  const recorded = await unionAll(
    tx
      .select({ id: characteristicResult.id })
      .from(characteristicResult)
      .where(
        and(
          inArray(characteristicResult.unitId, unitIds),
          eq(characteristicResult.createdBy, userId),
        ),
      ),
    tx
      .select({ id: defectRecord.id })
      .from(defectRecord)
      .where(and(inArray(defectRecord.unitId, unitIds), eq(defectRecord.createdBy, userId))),
    tx
      .select({ id: resultVoid.id })
      .from(resultVoid)
      .innerJoin(
        characteristicResult,
        eq(characteristicResult.id, resultVoid.characteristicResultId),
      )
      .where(and(inArray(characteristicResult.unitId, unitIds), eq(resultVoid.createdBy, userId))),
    tx
      .select({ id: resultVoid.id })
      .from(resultVoid)
      .innerJoin(defectRecord, eq(defectRecord.id, resultVoid.defectRecordId))
      .where(and(inArray(defectRecord.unitId, unitIds), eq(resultVoid.createdBy, userId))),
    tx
      .select({ id: unitResult.id })
      .from(unitResult)
      .where(and(inArray(unitResult.unitId, unitIds), eq(unitResult.createdBy, userId))),
    tx
      .select({ id: lotResult.id })
      .from(lotResult)
      .where(
        and(inArray(lotResult.inspectionId, [...inspectionIds]), eq(lotResult.createdBy, userId)),
      ),
  ).limit(1);
  return recorded.length > 0;
}
