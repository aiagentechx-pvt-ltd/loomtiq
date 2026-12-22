import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { lotResult, unitResult } from './result-schema';
import { inspection, inspectionUnit } from './schema';

const FAIL_VERDICT = 'fail';

/** What the stored results of a request say about releasing it. */
export interface RequestVerdicts {
  /** True when the request's lot result has the verdict `fail`. False with no inspection or no lot result. */
  readonly lotFailed: boolean;
  /** True when any unit result of the request has the verdict `fail`. False with no inspection. */
  readonly unitFailed: boolean;
}

/** Two statements, however many units the request has. */
export async function findRequestVerdicts(
  tx: AppDatabase,
  requestId: string,
): Promise<RequestVerdicts> {
  const lotRows = await tx
    .select({ verdict: lotResult.verdict })
    .from(lotResult)
    .innerJoin(inspection, eq(inspection.id, lotResult.inspectionId))
    .where(eq(inspection.requestId, requestId));
  // Through the inspection, so both joins use an index: inspection_unit has none on request_id.
  const failedUnitRows = await tx
    .select({ unitId: unitResult.unitId })
    .from(inspection)
    .innerJoin(inspectionUnit, eq(inspectionUnit.inspectionId, inspection.id))
    .innerJoin(unitResult, eq(unitResult.unitId, inspectionUnit.id))
    .where(and(eq(inspection.requestId, requestId), eq(unitResult.verdict, FAIL_VERDICT)))
    .limit(1);
  return {
    lotFailed: lotRows.some((row) => row.verdict === FAIL_VERDICT),
    unitFailed: failedUnitRows.length > 0,
  };
}
