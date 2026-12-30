import {
  inspectMoreAction,
  qualityDecisionErrors,
  type DispositionResult,
  type InspectMoreDecisionInput,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { AuditedRow, CommandSession } from '@loomtiq/write';
import {
  insertDisposition,
  insertDispositionLines,
  markRequestDecided,
  type RequestToDecide,
} from '../infra/disposition-repository';
import { findRequestVerdicts, findStockKeysWithoutResult } from '../infra/inspection-queries';
import { findInspectionOfRequest } from '../infra/inspection-repository';
import { hasRecordedResults } from '../infra/recorded-by-queries';
import { findEarlierResults, type EarlierRound } from '../infra/round-queries';
import type { NewRequestFactoryInput } from './create-request';
import { DecisionRefusal } from './decision-refusal';
import { auditedDecision, heldStock } from './disposition-support';
import { createFollowUpRequest } from './follow-up-request';
import { appendDecisionEvent, readItemClass, type ItemClassPorts } from './quality-events';
import { conflict, INSPECTED_STATE, earlierRoundsToDecide, loadRequest } from './request-to-decide';

const RECORDED_STATE = 'recorded';

export interface InspectMoreFactoryInput extends NewRequestFactoryInput {
  /** The branch's business date; without one the decision keeps no date. */
  readonly businessDate?: string;
  /** Whether the person holds `quality.inspection.approve`, which a failed lot needs. */
  readonly mayApprove?: boolean;
  readonly ports: NewRequestFactoryInput['ports'] & ItemClassPorts;
}

/** Units are asked for only while enough of the lot has no result in any round. */
async function refuseTooManyUnits(
  tx: AppDatabase,
  { request, rounds }: { request: RequestToDecide; rounds: readonly EarlierRound[] },
  furtherUnits: number,
): Promise<void> {
  const earlierResults = await findEarlierResults(tx, rounds);
  const openKeys = await findStockKeysWithoutResult(tx, request.id);
  const unitsLeft = openKeys.filter((stockKeyId) => !earlierResults.has(stockKeyId)).length;
  if (unitsLeft === 0) {
    throw new DecisionRefusal(qualityDecisionErrors.inspectMoreAllUnitsInspected, 'action');
  }
  if (furtherUnits > unitsLeft) {
    throw new DecisionRefusal(qualityDecisionErrors.furtherUnitsTooMany, 'furtherUnits', [
      `${furtherUnits} of ${unitsLeft}`,
    ]);
  }
}

/**
 * A further round can turn the verdict of a failed lot, so asking for it needs a second person: one
 * who may approve and recorded nothing of any round.
 */
async function refuseWithoutSecondPerson(
  { tx, stamp }: CommandSession<InspectMoreDecisionInput>,
  { mayApprove = false }: InspectMoreFactoryInput,
  inspectionIds: readonly string[],
): Promise<void> {
  if (!mayApprove || (await hasRecordedResults(tx, stamp.actorId, inspectionIds))) {
    throw new DecisionRefusal(qualityDecisionErrors.secondPersonNeeded, 'action');
  }
}

interface DecidableLot {
  readonly request: RequestToDecide;
  readonly earlierRounds: readonly EarlierRound[];
}

/** Refuses a request without a finished inspection, too many units, and a failed lot without a second person. */
async function loadToInspectMore(
  session: CommandSession<InspectMoreDecisionInput>,
  factory: InspectMoreFactoryInput,
): Promise<DecidableLot> {
  const { tx, input } = session;
  const request = await loadRequest(tx, factory.branchId, input);
  if (request.state !== INSPECTED_STATE) {
    throw new DecisionRefusal(qualityDecisionErrors.inspectMoreNeedsFinishedInspection, 'action');
  }
  const rounds = await earlierRoundsToDecide(tx, request);
  await refuseTooManyUnits(tx, { request, rounds }, input.furtherUnits);
  const { lotFailed } = await findRequestVerdicts(tx, request.id, rounds);
  if (lotFailed) {
    const own = await findInspectionOfRequest(tx, request.id);
    const earlierIds = rounds.map((round) => round.inspectionId);
    const inspectionIds = own ? [own.id, ...earlierIds] : earlierIds;
    await refuseWithoutSecondPerson(session, factory, inspectionIds);
  }
  return { request, earlierRounds: rounds };
}

/** Stores the decision, with a line for each stock key, and marks the request decided. */
async function storeDecision(
  { tx, input, stamp, actor }: CommandSession<InspectMoreDecisionInput>,
  { branchId, businessDate }: InspectMoreFactoryInput,
  request: RequestToDecide,
): Promise<{ dispositionId: string; auditedRows: readonly AuditedRow[] }> {
  const dispositionId = uuidv7();
  const held = heldStock(request);
  const decidedOn = businessDate ?? null;
  await insertDisposition(tx, stamp, {
    id: dispositionId,
    branchId,
    requestId: request.id,
    action: inspectMoreAction,
    state: RECORDED_STATE,
    reason: input.reason,
    movementId: null,
    decidedByName: actor.label,
    decidedOn,
    furtherUnits: input.furtherUnits,
  });
  await insertDispositionLines(tx, stamp, {
    dispositionId,
    branchId,
    lines: held.map(({ stockKeyId, handlingUnitCode, quantity }) => ({
      stockKeyId,
      handlingUnitCode,
      action: inspectMoreAction,
      quantityValue: quantity.value,
      quantityUnit: quantity.unit,
    })),
  });
  if (!(await markRequestDecided(tx, request, { ...stamp, version: request.version + 1 }))) {
    throw conflict();
  }
  return {
    dispositionId,
    auditedRows: auditedDecision({
      branchId,
      dispositionId,
      request,
      action: inspectMoreAction,
      state: RECORDED_STATE,
      lineCount: held.length,
      decidedOn,
      furtherUnits: input.furtherUnits,
    }),
  };
}

/**
 * Asks for more units of a lot whose inspection is finished: the request is decided, the stock stays
 * on hold where it is, and a new request for the same stock is made in the same transaction. The
 * finished inspection is never opened again.
 */
export async function inspectMore(
  session: CommandSession<InspectMoreDecisionInput>,
  factory: InspectMoreFactoryInput,
): Promise<{ result: DispositionResult; auditedRows: readonly AuditedRow[] }> {
  const lot = await loadToInspectMore(session, factory);
  const { request } = lot;
  const { dispositionId, auditedRows } = await storeDecision(session, factory, request);
  await appendDecisionEvent(
    session,
    {
      ...lot,
      itemClass: await readItemClass(session.tx, factory.ports, request.itemId),
      businessDate: factory.businessDate,
    },
    {
      dispositionId,
      action: inspectMoreAction,
      parts: heldStock(request).map(({ quantity }) => ({ action: inspectMoreAction, quantity })),
    },
  );
  const followUp = await createFollowUpRequest(session, factory, request.id);
  return {
    result: {
      commandId: session.input.commandId,
      dispositionId,
      version: session.stamp.version,
      state: RECORDED_STATE,
      movementId: null,
      followUpRequestId: followUp.requestId,
    },
    auditedRows: [...auditedRows, followUp.auditedRow],
  };
}
