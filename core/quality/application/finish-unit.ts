import { captureResultSchema, finishUnitSchema, type FinishUnitInput } from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
} from '@loomtiq/write';
import type { ScoreResult } from '../domain/scoring/method';
import { inspectionSave } from '../domain/permissions';
import {
  findInspectionToScore,
  insertUnitResult,
  markUnitFinished,
} from '../infra/result-repository';
import { type CaptureResult } from './capture-support';
import { growSample } from './grow-sample';
import { loadUnitToInspect } from './sampled-unit';
import { measuresOf, scoreUnit, scoringOf, type ScoringPorts } from './scoring-support';

const OPEN_STATE = 'open';
const FINISHED_STATE = 'finished';

export interface FinishUnitFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: ScoringPorts;
}

function conflict(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

function auditedFinish(input: {
  branchId: string;
  resultId: string;
  unitId: string;
  score: ScoreResult;
}): readonly AuditedRow[] {
  const { branchId, resultId, unitId, score } = input;
  return [
    {
      entity: 'unit_result',
      entityId: resultId,
      action: 'insert',
      branchId,
      fields: [
        { field: 'unit_id', after: unitId },
        { field: 'verdict', after: score.verdict },
        { field: 'grade', after: score.grade },
        ...score.measures.map((measure) => ({
          field: `measure_${measure.code}`,
          after: measure.value,
        })),
      ],
    },
    {
      entity: 'inspection_unit',
      entityId: unitId,
      action: 'update',
      branchId,
      fields: [{ field: 'state', before: OPEN_STATE, after: FINISHED_STATE }],
    },
  ];
}

/**
 * Scores an open unit from its current lines with the registered method, stores the result and
 * its measures, and freezes the unit. The first unit that fails can make the sample larger, as the
 * plan says. Nothing is stored when a required measurement is missing.
 */
export function finishUnitCommand(
  factory: FinishUnitFactoryInput,
): CommandDefinition<FinishUnitInput, CaptureResult> {
  return {
    module: 'quality',
    name: 'finish_unit',
    permission: { kind: 'catalogue', key: permissionKey(inspectionSave) },
    schema: finishUnitSchema,
    commandId: (input) => input.commandId,
    resultSchema: captureResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, actor } = session;
      const { unit, auditedJoining } = await loadUnitToInspect(
        session,
        factory.branchId,
        input.inspectionUnitId,
      );
      const run = await findInspectionToScore(tx, unit.inspectionId);
      if (!run) {
        throw new Error(
          `Inspection unit ${unit.id} names inspection ${unit.inspectionId}, which is missing.`,
        );
      }
      const scoring = scoringOf(factory.ports, run);
      const score = await scoreUnit(tx, scoring, unit.id);
      const resultId = uuidv7();
      await insertUnitResult(tx, stamp, {
        id: resultId,
        branchId: factory.branchId,
        unitId: unit.id,
        verdict: score.verdict,
        grade: score.grade,
        finishedByName: actor.label,
        measures: measuresOf(scoring.standard, score),
      });
      if (!(await markUnitFinished(tx, unit, { ...stamp, version: unit.version + 1 }))) {
        throw conflict();
      }
      const auditedGrowth =
        score.verdict === 'fail' ? await growSample(session, factory.branchId, unit) : [];
      return {
        result: { commandId: input.commandId, lineId: resultId },
        auditedRows: [
          ...auditedJoining,
          ...auditedFinish({
            branchId: factory.branchId,
            resultId,
            unitId: unit.id,
            score,
          }),
          ...auditedGrowth,
        ],
      };
    },
  };
}
