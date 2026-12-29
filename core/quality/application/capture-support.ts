import {
  captureErrors,
  type captureResultSchema,
  type inspectionErrors,
  type sampleErrors,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandSession,
  type WriteFailureBody,
} from '@loomtiq/write';
import type { AppDatabase } from '@loomtiq/db';
import type { z } from 'zod';
import { readSamplingSnapshot } from '../domain/sampling';
import {
  findInspectionToCapture,
  lockUnitToCapture,
  type UnitToCapture,
} from '../infra/result-line-repository';
import { findEarlierRounds, findJudgedStockKeys } from '../infra/round-queries';

const OPEN_STATE = 'open';
const FIRST_ROUND = 1;

export type CaptureResult = z.infer<typeof captureResultSchema>;
export type CaptureError =
  | (typeof captureErrors)[keyof typeof captureErrors]
  | (typeof sampleErrors)[keyof typeof sampleErrors]
  | typeof inspectionErrors.standardFixedByRound;

/** The unit a capture goes to, and the standard its inspection is judged by. */
export interface OpenUnit {
  readonly id: string;
  readonly version: number;
  readonly inspectionId: string;
  readonly requestId: string;
  readonly standardCode: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
  /** The sampling plan its inspection started with, as stored; null in a first round with no plan. */
  readonly samplingSnapshot: string | null;
}

/**
 * A coded refusal of a capture. It is a `WriteError`, so every host filter gives it its status,
 * and its body carries the contract code instead of the generic one.
 */
export class CaptureRefusal extends WriteError {
  /** `named` lists the codes or labels the refusal is about; they follow the contract's words in the field message. */
  constructor(
    private readonly error: CaptureError,
    field: string,
    named: readonly string[] = [],
  ) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field, message: [error.message, ...named].join(' ') }],
    });
    this.name = 'CaptureRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.error.code, message: this.error.message };
  }
}

export function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
}

/** In a further round, a unit that an earlier one judged is not inspected again. */
async function refuseJudgedEarlier(
  tx: AppDatabase,
  { requestId, stockKeyId }: UnitToCapture,
  samplingSnapshot: string | null,
): Promise<void> {
  if (samplingSnapshot === null || readSamplingSnapshot(samplingSnapshot).round === FIRST_ROUND) {
    return;
  }
  const judgedKeys = await findJudgedStockKeys(tx, await findEarlierRounds(tx, requestId));
  if (judgedKeys.has(stockKeyId)) {
    throw new CaptureRefusal(captureErrors.unitJudgedEarlier, 'inspectionUnitId');
  }
}

/**
 * Locks the unit row, then checks it is on this branch and that the unit and its inspection are
 * open. A finished unit changes nothing (ADR-0026 D3): the correction of a line is a void row, and
 * a void is refused here too.
 */
export async function loadOpenUnit(
  session: Pick<CommandSession<unknown>, 'tx' | 'scope'>,
  branchId: string,
  unitId: string,
): Promise<OpenUnit> {
  const { tx, scope } = session;
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
  }
  const unit = await lockUnitToCapture(tx, unitId);
  if (!unit || unit.branchId !== branchId) {
    throw notFound();
  }
  if (unit.state !== OPEN_STATE) {
    throw new CaptureRefusal(captureErrors.unitFinished, 'inspectionUnitId');
  }
  const parent = await findInspectionToCapture(tx, unit.inspectionId);
  if (!parent) {
    throw new Error(
      `Inspection unit ${unit.id} names inspection ${unit.inspectionId}, which is missing.`,
    );
  }
  if (parent.state !== OPEN_STATE) {
    throw new CaptureRefusal(captureErrors.inspectionNotOpen, 'inspectionUnitId');
  }
  await refuseJudgedEarlier(tx, unit, parent.samplingSnapshot);
  return {
    id: unit.id,
    version: unit.version,
    inspectionId: unit.inspectionId,
    requestId: unit.requestId,
    quantityValue: unit.quantityValue,
    quantityUnit: unit.quantityUnit,
    standardCode: parent.standardCode,
    samplingSnapshot: parent.samplingSnapshot,
  };
}

/** The one audit row of a capture: the new line, inserted, with what it holds. */
export function auditedLine(
  entity: string,
  line: { id: string; branchId: string; fields: AuditedRow['fields'] },
): readonly AuditedRow[] {
  return [
    { entity, entityId: line.id, action: 'insert', branchId: line.branchId, fields: line.fields },
  ];
}
