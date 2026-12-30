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
import { readSamplingSnapshot } from '../domain/sampling';
import {
  finishRequestInspection,
  lockRequestToStart,
  type RequestToStart,
} from '../infra/request-repository';
import {
  countFailedUnits,
  findStoredUnitScores,
  insertLotResult,
  lockInspectionOfRequest,
  lockUnitsOfInspection,
  markInspectionFinished,
  type InspectionToScore,
  type NewResultMeasure,
  type UnitOfInspection,
} from '../infra/result-repository';
import { findSampleRows } from '../infra/sample-repository';
import { CaptureRefusal, notFound } from './capture-support';
import { earlierRoundsOf } from './earlier-rounds';
import { appendLotResultEvent, readItemClass, type ItemClassPorts } from './quality-events';
import { currentSample, missingFromSample } from './sample-progress';
import { measuresOf, scoreLot, scoringOf, type ScoringPorts } from './scoring-support';

const OPEN_STATE = 'open';
const FINISHED_STATE = 'finished';
const WAITING_STATE = 'awaiting_decision';

export interface FinishInspectionFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  /** The branch's business date, for the event of the result. Without one it takes the date of the stamp in UTC. */
  readonly businessDate?: string;
  readonly ports: ScoringPorts & ItemClassPorts;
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
function refuseUnfinishedUnits(units: readonly UnitOfInspection[]): void {
  const unfinishedLabels = units
    .filter((unit) => unit.state === OPEN_STATE && unit.hasCurrentLines)
    .map((unit) => unit.label);
  if (unfinishedLabels.length > 0) {
    throw new CaptureRefusal(captureErrors.unitNotFinished, 'requestId', unfinishedLabels);
  }
}

/**
 * Refuses while the inspection has too little: with a sampling plan, or in a further round, a sample
 * that is not finished; without one, fewer finished units than the standard's minimum.
 */
async function refuseTooLittleInspected(
  tx: AppDatabase,
  run: InspectionToScore,
  units: readonly UnitOfInspection[],
): Promise<void> {
  const snapshot =
    run.samplingSnapshot === null ? null : readSamplingSnapshot(run.samplingSnapshot);
  const finishedCount = units.filter((unit) => unit.state === FINISHED_STATE).length;
  const isSampled = snapshot !== null && !snapshot.skipped;
  if (finishedCount < (isSampled ? 1 : run.minimumUnits)) {
    throw new CaptureRefusal(captureErrors.tooFewUnits, 'requestId');
  }
  if (!isSampled) {
    return;
  }
  const sample = currentSample(units, await findSampleRows(tx, run.id));
  const hasFailedUnit = (await countFailedUnits(tx, run.id)) > 0;
  const { error, named } = missingFromSample(snapshot, sample, hasFailedUnit);
  if (named.length > 0) {
    throw new CaptureRefusal(error, 'requestId', named);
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
 * Scores the lot from the stored figures of the units finished in this round and the earlier ones, stores the lot result, finishes the
 * inspection and hands the request to the decision. With a sample, every unit of it must be finished.
 * Units never started stay open.
 */
async function finishInspection(
  session: CommandSession<FinishInspectionInput>,
  factory: FinishInspectionFactoryInput,
): Promise<{ result: StartInspectionResult; auditedRows: readonly AuditedRow[] }> {
  const { input, tx, scope } = session;
  if (!scope.branchIds.includes(factory.branchId)) {
    throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
  }
  const lot = await lockOpenLot(tx, input, factory.branchId);
  const { request, run } = lot;
  const scoring = scoringOf(factory.ports, run);
  const units = await lockUnitsOfInspection(tx, run.id);
  refuseUnfinishedUnits(units);
  await refuseTooLittleInspected(tx, run, units);
  const rounds = await earlierRoundsOf(tx, {
    requestId: request.id,
    samplingSnapshot: run.samplingSnapshot,
  });
  const storedScores = await findStoredUnitScores(tx, [
    run.id,
    ...rounds.map((round) => round.inspectionId),
  ]);
  const score = scoreLot(scoring, storedScores);
  const resultId = await storeFinish(session, {
    lot,
    score,
    measures: measuresOf(scoring.standard, score),
    unitsInspected: storedScores.length,
  });
  await appendLotResultEvent(
    session,
    {
      request,
      earlierRounds: rounds,
      itemClass: await readItemClass(tx, factory.ports, request.itemId),
      businessDate: factory.businessDate,
    },
    { standard: scoring.standard, score },
  );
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
}

/** Finishes an inspection: `finishInspection` says what it stores. */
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
    handle: (session) => finishInspection(session, factory),
  };
}
