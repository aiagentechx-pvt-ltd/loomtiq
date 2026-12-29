import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { resultMeasure, unitResult } from './result-schema';
import { inspection, inspectionRequestStockKey, inspectionUnit } from './schema';

export interface LastUnitResultRow {
  readonly handlingUnitCode: string;
  readonly resultId: string;
  readonly standardCode: string;
  readonly verdict: string;
  readonly grade: string | null;
  readonly finishedAt: Date;
}

export interface UnitResultMeasureRow {
  readonly unitResultId: string;
  readonly code: string;
  readonly value: string;
  readonly decimals: number;
}

/** Finished unit results of the branch for these handling unit codes. One statement. */
export async function findFinishedUnitResults(
  tx: AppDatabase,
  branchId: string,
  handlingUnitCodes: readonly string[],
): Promise<readonly LastUnitResultRow[]> {
  if (handlingUnitCodes.length === 0) {
    return [];
  }
  return tx
    .select({
      handlingUnitCode: inspectionRequestStockKey.handlingUnitCode,
      resultId: unitResult.id,
      standardCode: inspection.standardCode,
      verdict: unitResult.verdict,
      grade: unitResult.grade,
      finishedAt: unitResult.createdAt,
    })
    .from(inspectionRequestStockKey)
    .innerJoin(
      inspectionUnit,
      and(
        eq(inspectionUnit.requestId, inspectionRequestStockKey.requestId),
        eq(inspectionUnit.stockKeyId, inspectionRequestStockKey.stockKeyId),
        eq(inspectionUnit.branchId, branchId),
      ),
    )
    .innerJoin(inspection, eq(inspection.id, inspectionUnit.inspectionId))
    .innerJoin(unitResult, eq(unitResult.unitId, inspectionUnit.id))
    .where(
      and(
        eq(inspectionRequestStockKey.branchId, branchId),
        inArray(inspectionRequestStockKey.handlingUnitCode, [...handlingUnitCodes]),
      ),
    );
}

/** The stored figures of these unit results. One statement. */
export async function findMeasuresOfUnitResults(
  tx: AppDatabase,
  unitResultIds: readonly string[],
): Promise<readonly UnitResultMeasureRow[]> {
  if (unitResultIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({
      unitResultId: resultMeasure.unitResultId,
      code: resultMeasure.code,
      value: resultMeasure.value,
      decimals: resultMeasure.decimals,
    })
    .from(resultMeasure)
    .where(inArray(resultMeasure.unitResultId, [...unitResultIds]));
  return rows.flatMap((row) =>
    row.unitResultId === null
      ? []
      : [
          {
            unitResultId: row.unitResultId,
            code: row.code,
            value: row.value,
            decimals: row.decimals,
          },
        ],
  );
}
