import { sampleErrors } from '@loomtiq/contracts';
import type { AuditedRow, CommandSession } from '@loomtiq/write';
import { readSamplingSnapshot } from '../domain/sampling';
import {
  findLotOfUnit,
  findSampleEntriesOfUnit,
  insertJoiningUnits,
  type JoinedRow,
} from '../infra/sample-repository';
import { CaptureRefusal, loadOpenUnit, type OpenUnit } from './capture-support';

/** An open unit to work on, with the audit rows of its joining the sample when it has just joined. */
export interface UnitToInspect {
  readonly unit: OpenUnit;
  readonly auditedJoining: readonly AuditedRow[];
}

/** The audit row of a unit that joined the sample, with why. */
export function auditedJoin(branchId: string, joined: JoinedRow): AuditedRow {
  return {
    entity: 'inspection_sample_unit',
    entityId: joined.id,
    action: 'insert',
    branchId,
    fields: [
      { field: 'inspection_unit_id', after: joined.inspectionUnitId },
      { field: 'entry', after: 'joined' },
      { field: 'origin', after: joined.origin },
    ],
  };
}

function hasSample({ samplingSnapshot }: OpenUnit): boolean {
  return samplingSnapshot !== null && !readSamplingSnapshot(samplingSnapshot).skipped;
}

/**
 * Loads an open unit that the inspector works on. With a sampling plan, working on a unit outside
 * the sample adds it, with the origin `inspector`; a unit taken out of the sample is refused.
 */
export async function loadUnitToInspect(
  session: Pick<CommandSession<unknown>, 'tx' | 'scope' | 'stamp'>,
  branchId: string,
  unitId: string,
): Promise<UnitToInspect> {
  const { tx, stamp } = session;
  const unit = await loadOpenUnit(session, branchId, unitId);
  if (!hasSample(unit)) {
    return { unit, auditedJoining: [] };
  }
  const entries = await findSampleEntriesOfUnit(tx, unit.id);
  if (entries.includes('taken_out')) {
    throw new CaptureRefusal(sampleErrors.unitRemovedFromSample, 'inspectionUnitId');
  }
  if (entries.includes('joined')) {
    return { unit, auditedJoining: [] };
  }
  const joined = await insertJoiningUnits(tx, stamp, {
    inspectionId: unit.inspectionId,
    branchId,
    units: [
      {
        inspectionUnitId: unit.id,
        origin: 'inspector',
        lotCode: await findLotOfUnit(tx, unit.id),
      },
    ],
  });
  return { unit, auditedJoining: joined.map((row) => auditedJoin(branchId, row)) };
}
