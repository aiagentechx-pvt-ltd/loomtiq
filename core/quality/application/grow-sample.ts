import type { AuditedRow, CommandSession } from '@loomtiq/write';
import {
  lotSeed,
  pickUnits,
  raisedSampleSize,
  readSamplingSnapshot,
  type SamplingSnapshot,
} from '../domain/sampling';
import { countFailedUnits } from '../infra/result-repository';
import {
  findSampleRows,
  findUnitsWithLot,
  insertJoiningUnits,
  type JoiningUnit,
} from '../infra/sample-repository';
import type { OpenUnit } from './capture-support';
import { auditedJoin } from './sampled-unit';

const FIRST_ROUND = 1;
const FIRST_FAILURE = 1;

/** The plan, when a failed unit makes the system pick more units; null when it picks none. */
function growingPlan(snapshot: SamplingSnapshot) {
  const { plan, skipped, round } = snapshot;
  if (!plan || skipped || round > FIRST_ROUND || plan.onUnitFail.action === 'none') {
    return null;
  }
  const { selection } = plan;
  return selection === 'manual' ? null : { plan, selection };
}

/**
 * Adds the extra units the plan asks for when the unit just finished is the first of its inspection
 * to fail. Only the unit row is locked, so two units that fail at once may both come here: they pick
 * the same units, and the insert leaves those that have joined already as they are.
 */
export async function growSample(
  { tx, stamp }: Pick<CommandSession<unknown>, 'tx' | 'stamp'>,
  branchId: string,
  { inspectionId, requestId, samplingSnapshot }: OpenUnit,
): Promise<readonly AuditedRow[]> {
  const snapshot = samplingSnapshot === null ? null : readSamplingSnapshot(samplingSnapshot);
  const growing = snapshot && growingPlan(snapshot);
  if (!growing || (await countFailedUnits(tx, inspectionId)) !== FIRST_FAILURE) {
    return [];
  }
  const { plan, selection } = growing;
  const units = await findUnitsWithLot(tx, inspectionId);
  const rows = await findSampleRows(tx, inspectionId);
  const excludedIds = new Set(rows.map((row) => row.inspectionUnitId));
  const joining = snapshot.lots.flatMap(({ lotCode, lotSize, targetSize }): JoiningUnit[] => {
    const picked = pickUnits(
      {
        units: units.filter((unit) => unit.lotCode === lotCode),
        excludedIds,
        selection,
        seed: `${lotSeed(requestId, lotCode)}:raise`,
      },
      raisedSampleSize(plan, lotSize, targetSize) - targetSize,
    );
    return picked.map((unit) => ({ inspectionUnitId: unit.id, origin: 'failed_unit', lotCode }));
  });
  const joined = await insertJoiningUnits(tx, stamp, { inspectionId, branchId, units: joining });
  return joined.map((row) => auditedJoin(branchId, row));
}
