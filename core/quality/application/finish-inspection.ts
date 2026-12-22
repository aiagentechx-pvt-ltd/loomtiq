import {
  captureErrors,
  finishInspectionSchema,
  startInspectionResultSchema,
  type FinishInspectionInput,
  type StartInspectionResult,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import type { ScoreResult } from '../domain/scoring/method';
import { inspectionSave } from '../domain/permissions';
import {
  finishRequestInspection,
  lockRequestToStart,
  type RequestToStart,
} from '../infra/request-repository';
import {
  findStoredUnitScores,
  insertLotResult,
  lockInspectionOfRequest,
  lockUnitsOfInspection,
  markInspectionFinished,
  type InspectionToScore,
  type NewResultMeasure,
} from '../infra/result-repository';
import { CaptureRefusal, notFound } from './capture-support';
import { measuresOf, scoreLot, scoringOf, type ScoringPorts } from './scoring-support';

const OPEN_STATE = 'open';
const FINISHED_STATE = 'finished';
const WAITING_STATE = 'awaiting_decision';

export interface FinishInspectionFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: ScoringPorts;
}

function staleVersion(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

interface OpenLot {
  readonly request: RequestToStart;
  readonly run: InspectionToScore;
}

/** Locks the request, then the inspection; the request must be on this branch, at the expected version, with an open inspection. */
async function lockOpenLot(
  tx: AppDatabase,
  input: FinishInspectionInput,
  branchId: string,
): Promise<OpenLot> {
  const request = await lockRequestToStart(tx, input.requestId);
  if (!request || request.branchId !== branchId) {
    throw notFound();
  }
  if (request.version !== input.expectedRequestVersion) {
    throw staleVersion();
  }
  const run = await lockInspectionOfRequest(tx, request.id);
  if (!run) {
    throw notFound();
  }
  if (run.state !== OPEN_STATE) {
    throw new CaptureRefusal(captureErrors.inspectionNotOpen, 'requestId');
  }
  return { request, run };
}

/** Refuses while a unit with current lines is not finished, naming each by its label. */
async function refuseUnfinishedUnits(tx: AppDatabase, inspectionId: string): Promise<void> {
  const units = await lockUnitsOfInspection(tx, inspectionId);
  const unfinishedLabels = units
    .filter((unit) => unit.state === OPEN_STATE && unit.hasCurrentLines)
    .map((unit) => unit.label);
  if (unfinishedLabels.length > 0) {
    throw new CaptureRefusal(captureErrors.unitNotFinished, 'requestId', unfinishedLabels);
  }
}

function auditedFinish(input: {
  branchId: string;
  resultId: string;
  lot: OpenLot;
  score: ScoreResult;
  unitsInspected: number;
}): readonly AuditedRow[] {
  const { branchId, resultId, lot, score } = input;
  return [
    {
      entity: 'lot_result',
      entityId: resultId,
      action: 'insert',
      branchId,
      fields: [
        { field: 'inspection_id', after: lot.run.id },
        { field: 'verdict', after: score.verdict },
        { field: 'grade', after: score.grade },
        { field: 'units_inspected', after: String(input.unitsInspected) },
        ...score.measures.map((measure) => ({
          field: `measure_${measure.code}`,
          after: measure.value,
        })),
      ],
    },
    {
      entity: 'inspection',
      entityId: lot.run.id,
      action: 'update',
      branchId,
      fields: [{ field: 'state', before: OPEN_STATE, after: FINISHED_STATE }],
    },
    {
      entity: 'inspection_request',
      entityId: lot.request.id,
      action: 'update',
      branchId,
      fields: [{ field: 'state', before: lot.request.state, after: WAITING_STATE }],
    },
  ];
}

/** Stores the lot result, finishes the inspection and moves the request on; returns the lot result's id. */
async function storeFinish(
  session: CommandSession<FinishInspectionInput>,
  finish: {
    lot: OpenLot;
    score: ScoreResult;
    measures: NewResultMeasure[];
    unitsInspected: number;
  },
): Promise<string> {
  const { tx, stamp, actor } = session;
  const { request, run } = finish.lot;
  const resultId = uuidv7();
  await insertLotResult(tx, stamp, {
    id: resultId,
    branchId: run.branchId,
    inspectionId: run.id,
    verdict: finish.score.verdict,
    grade: finish.score.grade,
    unitsInspected: finish.unitsInspected,
    finishedByName: actor.label,
    measures: finish.measures,
  });
  const inspectionMarked = await markInspectionFinished(tx, run, {
    ...stamp,
    version: run.version + 1,
  });
  const requestMoved = await finishRequestInspection(tx, request, {
    ...stamp,
    version: request.version + 1,
  });
  if (!inspectionMarked || !requestMoved) {
    throw staleVersion();
  }
  return resultId;
}

/**
 * Scores the lot from the finished units' stored figures, stores the lot result, finishes the
 * inspection and hands the request to the decision. Units never started stay open.
 */
export function finishInspectionCommand(
  factory: FinishInspectionFactoryInput,
): CommandDefinition<FinishInspectionInput, StartInspectionResult> {
  return {
    module: 'quality',
    name: 'finish_inspection',
    permission: { kind: 'catalogue', key: permissionKey(inspectionSave) },
    schema: finishInspectionSchema,
    commandId: (input) => input.commandId,
    resultSchema: startInspectionResultSchema,
    handle: async (session) => {
      const { input, tx, scope } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      const lot = await lockOpenLot(tx, input, factory.branchId);
      const { request, run } = lot;
      const scoring = scoringOf(factory.ports, run);
      await refuseUnfinishedUnits(tx, run.id);
      const storedScores = await findStoredUnitScores(tx, run.id);
      if (storedScores.length < run.minimumUnits) {
        throw new CaptureRefusal(captureErrors.tooFewUnits, 'requestId');
      }
      const score = scoreLot(scoring, storedScores);
      const resultId = await storeFinish(session, {
        lot,
        score,
        measures: measuresOf(scoring.standard, score),
        unitsInspected: storedScores.length,
      });
      const version = request.version + 1;
      return {
        result: {
          commandId: input.commandId,
          requestId: request.id,
          inspectionId: run.id,
          version,
          state: WAITING_STATE,
        },
        auditedRows: auditedFinish({
          branchId: factory.branchId,
          resultId,
          lot,
          score,
          unitsInspected: storedScores.length,
        }),
      };
    },
  };
}
