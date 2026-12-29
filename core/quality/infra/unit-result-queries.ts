import { and, desc, eq, inArray } from 'drizzle-orm';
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

/**
 * The newest finished result of each of these handling unit codes on the branch, one row per code.
 * The finish time decides; the id only breaks a tie, since two servers' clocks can order ids otherwise.
 */
export async function findNewestUnitResults(
  tx: AppDatabase,
  branchId: string,
  handlingUnitCodes: readonly string[],
): Promise<readonly LastUnitResultRow[]> {
  if (handlingUnitCodes.length === 0) {
    return [];
  }
  return tx
    .selectDistinctOn([inspectionRequestStockKey.handlingUnitCode], {
      handlingUnitCode: inspectionRequestStockKey.handlingUnitCode,
      resultId: unitResult.id,
      standardCode: inspection.standardCode,
      verdict: unitResult.verdict,
      grade: unitResult.grade,
      finishedAt: unitResult.createdAt,
    })
    .from(inspectionRequestStockKey)
    .innerJoin(inspection, eq(inspection.requestId, inspectionRequestStockKey.requestId))
    .innerJoin(
      inspectionUnit,
      and(
        eq(inspectionUnit.inspectionId, inspection.id),
        eq(inspectionUnit.stockKeyId, inspectionRequestStockKey.stockKeyId),
      ),
    )
    .innerJoin(unitResult, eq(unitResult.unitId, inspectionUnit.id))
    .where(
      and(
        eq(inspectionRequestStockKey.branchId, branchId),
        inArray(inspectionRequestStockKey.handlingUnitCode, [...handlingUnitCodes]),
      ),
    )
    .orderBy(
      inspectionRequestStockKey.handlingUnitCode,
      desc(unitResult.createdAt),
      desc(unitResult.id),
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
