import {
  captureErrors,
  removeSampleUnitResultSchema,
  removeSampleUnitSchema,
  sampleErrors,
  type RemoveSampleUnitInput,
  type RemoveSampleUnitResult,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { AuditedRow, CommandDefinition, CommandSession } from '@loomtiq/write';
import { lotSeed, pickReplacement, readSamplingSnapshot } from '../domain/sampling';
import { inspectionSave } from '../domain/permissions';
import {
  lockUnitToCapture,
  unitHasLines,
  type UnitToCapture,
} from '../infra/result-line-repository';
import {
  findSampleRows,
  findUnitsWithLot,
  insertJoiningUnits,
  insertUnitTakenOut,
  lockInspectionOfUnit,
  type InspectionToSample,
  type JoinedRow,
  type SampleRow,
} from '../infra/sample-repository';
import { findEarlierRounds, findJudgedStockKeys } from '../infra/round-queries';
import { CaptureRefusal, notFound } from './capture-support';
import type { QualityPorts } from './ports';
import { auditedJoin } from './sampled-unit';

const OPEN_STATE = 'open';
const FIRST_ROUND = 1;
const PLAN_ORIGIN = 'plan';
const UNIT_FIELD = 'inspectionUnitId';

export interface RemoveSampleUnitFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<QualityPorts, 'defectCatalogue'>;
}

/** The unit to take out, with its inspection and every row of the sample as they are under the locks. */
interface UnitInSample {
  readonly unit: UnitToCapture;
  readonly run: InspectionToSample;
  readonly rows: readonly SampleRow[];
  readonly joined: SampleRow;
}

/** The inspection first, then the unit: the order in which finishing an inspection locks them. */
async function lockOpenRun(
  tx: AppDatabase,
  unitId: string,
  branchId: string,
): Promise<{ run: InspectionToSample; unit: UnitToCapture }> {
  const run = await lockInspectionOfUnit(tx, { unitId, branchId });
  const unit = run && (await lockUnitToCapture(tx, unitId));
  if (!run || !unit) {
    throw notFound();
  }
  if (run.state !== OPEN_STATE) {
    throw new CaptureRefusal(captureErrors.inspectionNotOpen, UNIT_FIELD);
  }
  return { run, unit };
}

/** Refuses a unit that is not in the sample, or that must stay in it. */
async function loadRemovable(
  tx: AppDatabase,
  unitId: string,
  branchId: string,
): Promise<UnitInSample> {
  const { run, unit } = await lockOpenRun(tx, unitId, branchId);
  const rows = await findSampleRows(tx, run.id);
  const rowsOfUnit = rows.filter((row) => row.inspectionUnitId === unit.id);
  const joined = rowsOfUnit.find((row) => row.entry === 'joined');
  if (!joined) {
    throw new CaptureRefusal(sampleErrors.unitNotInSample, UNIT_FIELD, [unit.label]);
  }
  if (rowsOfUnit.some((row) => row.entry === 'taken_out')) {
    throw new CaptureRefusal(sampleErrors.unitRemovedFromSample, UNIT_FIELD, [unit.label]);
  }
  if (joined.origin === 'flag' || joined.origin === 'failed_unit') {
    throw new CaptureRefusal(sampleErrors.unitJoinedByRule, UNIT_FIELD, [unit.label]);
  }
  if (unit.state !== OPEN_STATE || (await unitHasLines(tx, unit.id))) {
    throw new CaptureRefusal(sampleErrors.unitHasResult, UNIT_FIELD, [unit.label]);
  }
  return { unit, run, rows, joined };
}

function refuseUnknownReason(
  reasonCode: string,
  defectCatalogue: QualityPorts['defectCatalogue'],
): void {
  const reasons = defectCatalogue?.().unitRemovalReasons ?? [];
  if (!reasons.some((reason) => reason.code === reasonCode)) {
    throw new CaptureRefusal(sampleErrors.removalReasonUnknown, 'reasonCode');
  }
}

/**
 * Joins the next unit of the same lot by the rule of the plan, or in a further round the next one of
 * any lot without a result; null when the plan picks none, when
 * the inspector added the unit taken out, or when none is left.
 */
async function joinReplacement(
  { tx, stamp }: Pick<CommandSession<unknown>, 'tx' | 'stamp'>,
  branchId: string,
  { unit, run, rows, joined }: UnitInSample,
): Promise<JoinedRow | null> {
  const snapshot =
    run.samplingSnapshot === null ? null : readSamplingSnapshot(run.samplingSnapshot);
  const plan = snapshot?.plan;
  if (!plan || plan.selection === 'manual' || joined.origin !== PLAN_ORIGIN) {
    return null;
  }
  const { lotCode } = joined;
  const isFurtherRound = snapshot.round > FIRST_ROUND;
  const units = await findUnitsWithLot(tx, run.id);
  const judgedKeys = isFurtherRound
    ? await findJudgedStockKeys(tx, await findEarlierRounds(tx, run.requestId))
    : new Set<string>();
  const position = units.find((candidate) => candidate.id === unit.id)?.position ?? 0;
  const pick = {
    units: units.filter(
      (candidate) =>
        (isFurtherRound || candidate.lotCode === lotCode) && !judgedKeys.has(candidate.stockKeyId),
    ),
    selection: plan.selection,
    seed: lotSeed(run.requestId, isFurtherRound ? null : lotCode),
  };
  const removalCount = rows.filter((row) => row.entry === 'taken_out').length + 1;
  const excludedIds = new Set(rows.map((row) => row.inspectionUnitId));
  for (;;) {
    const next = pickReplacement({ ...pick, excludedIds }, { position, removalCount });
    if (!next) {
      return null;
    }
    const [stored] = await insertJoiningUnits(tx, stamp, {
      inspectionId: run.id,
      branchId,
      units: [{ inspectionUnitId: next.id, origin: PLAN_ORIGIN, lotCode }],
    });
    if (stored) {
      return stored;
    }
    // A capture or a failed unit added it at this moment, so the next one takes the place.
    excludedIds.add(next.id);
  }
}

function auditedRemoval(input: {
  branchId: string;
  rowId: string;
  unitId: string;
  reasonCode: string;
  replacement: JoinedRow | null;
}): readonly AuditedRow[] {
  const { branchId, rowId, unitId, reasonCode, replacement } = input;
  const removal: AuditedRow = {
    entity: 'inspection_sample_unit',
    entityId: rowId,
    action: 'insert',
    branchId,
    fields: [
      { field: 'inspection_unit_id', after: unitId },
      { field: 'entry', after: 'taken_out' },
      { field: 'reason_code', after: reasonCode },
    ],
  };
  return replacement ? [removal, auditedJoin(branchId, replacement)] : [removal];
}

/**
 * Takes a unit that cannot be inspected out of the sample, with a reason of the pack. The unit's
 * `joined` row stays and a `taken_out` row is added; for a unit of the plan the next one joins.
 */
export function removeSampleUnitCommand(
  factory: RemoveSampleUnitFactoryInput,
): CommandDefinition<RemoveSampleUnitInput, RemoveSampleUnitResult> {
  return {
    module: 'quality',
    name: 'remove_sample_unit',
    permission: { kind: 'catalogue', key: permissionKey(inspectionSave) },
    schema: removeSampleUnitSchema,
    commandId: (input) => input.commandId,
    resultSchema: removeSampleUnitResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, actor, scope } = session;
      const { branchId, ports } = factory;
      if (!scope.branchIds.includes(branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      const removable = await loadRemovable(tx, input.inspectionUnitId, branchId);
      refuseUnknownReason(input.reasonCode, ports.defectCatalogue);
      const { unit, run, joined } = removable;
      const rowId = uuidv7();
      await insertUnitTakenOut(tx, stamp, {
        id: rowId,
        inspectionId: run.id,
        branchId,
        inspectionUnitId: unit.id,
        lotCode: joined.lotCode,
        reasonCode: input.reasonCode,
        removedByName: actor.label,
      });
      const replacement = await joinReplacement(session, branchId, removable);
      return {
        result: {
          commandId: input.commandId,
          inspectionUnitId: unit.id,
          replacementUnitId: replacement?.inspectionUnitId ?? null,
        },
        auditedRows: auditedRemoval({
          branchId,
          rowId,
          unitId: unit.id,
          reasonCode: input.reasonCode,
          replacement,
        }),
      };
    },
  };
}
