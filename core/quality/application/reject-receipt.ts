import {
  movementResultSchema,
  qualityDecisionErrors,
  receiptRejectedSchema,
  rejectReceiptSchema,
  type ChangeStatusCommand,
  type ReceiptRejected,
  type RejectReceiptInput,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  deriveCommandId,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { dispositionSave } from '../domain/permissions';
import {
  findDispositionsOfRequests,
  findRequestsToDecide,
  insertDisposition,
  insertDispositionLines,
  markRequestDecided,
  type NewDispositionLine,
  type RequestToDecide,
} from '../infra/disposition-repository';
import {
  findReleasedRequestNumber,
  lockRequestsOfReceipt,
  type RequestOfReceipt,
} from '../infra/receipt-result-repository';
import { findEarlierRounds } from '../infra/round-queries';
import { DecisionRefusal } from './decision-refusal';
import { auditedDecision, heldStock, type HeldStock } from './disposition-support';
import { recordMeasuredValues } from './measured-attributes';
import type { QualityPorts } from './ports';
import { appendDecisionEvent, readItemClasses, type ItemClassPorts } from './quality-events';
import { refuseUncoveredStock } from './uncovered-stock';

const DECIDABLE_STATES = ['ready', 'awaiting_decision'];
/** A cancelled request holds nothing to decide; it is listed with the skipped ones. */
const CANCELLED_STATE = 'cancelled';
const REJECT_ACTION = 'reject';
const REJECT_REASON_CODE = 'quality_reject';
const REJECT_STATUS = 'blocked';
const REJECT_STATUS_REASON = 'rejected';

export interface RejectReceiptFactoryInput {
  /** The principal's active branch; the body carries no branch (the write path strips scope keys). */
  readonly branchId: string;
  /** The branch's business date. Without one the stock moves on the date of the stamp in UTC, and the decision keeps no date. */
  readonly businessDate?: string;
  readonly ports: Pick<
    QualityPorts,
    | 'changeStockStatus'
    | 'findUncoveredStock'
    | 'lockStockToReject'
    | 'standards'
    | 'recordMeasuredAttributes'
  > &
    ItemClassPorts;
}

interface RejectedRequest {
  readonly requestId: string;
  readonly dispositionId: string;
  readonly movementId: string | null;
}

interface SkippedRequest {
  readonly requestId: string;
  readonly number: string;
}

function conflict(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

function dispositionLineOf(line: HeldStock): NewDispositionLine {
  return {
    stockKeyId: line.stockKeyId,
    handlingUnitCode: line.handlingUnitCode,
    action: REJECT_ACTION,
    quantityValue: line.quantity.value,
    quantityUnit: line.quantity.unit,
  };
}

function statusLinesOf(planned: readonly HeldStock[]): ChangeStatusCommand['lines'] {
  return planned.map((line) => ({
    stockKeyId: line.stockKeyId,
    quantity: line.quantity,
    toStatus: REJECT_STATUS,
    toStatusReason: REJECT_STATUS_REASON,
  }));
}

function statusChangeBody(
  commandId: string,
  planned: readonly HeldStock[],
  context: { dispositionId: string; businessDate: string },
): ChangeStatusCommand {
  return {
    commandId,
    businessDate: context.businessDate,
    reasonCode: REJECT_REASON_CODE,
    dispositionId: context.dispositionId,
    lines: statusLinesOf(planned),
  };
}

/**
 * Moves every held stock key through inventory, then hands on what was measured on them. Null when
 * the request holds no stock key.
 */
async function postStock(
  session: CommandSession<RejectReceiptInput>,
  factory: RejectReceiptFactoryInput,
  decision: { requestId: string; planned: readonly HeldStock[]; dispositionId: string },
): Promise<string | null> {
  const { requestId, planned, dispositionId } = decision;
  if (planned.length === 0) {
    return null;
  }
  const { tx, executeNested, stamp } = session;
  const { branchId, ports } = factory;
  // Derived per request: two requests of a receipt can hold the same stock key, and their measured
  // values would otherwise share one command id.
  const commandId = deriveCommandId(session.input.commandId, requestId);
  const businessDate = factory.businessDate ?? stamp.at.toISOString().slice(0, 10);
  const result = await ports.changeStockStatus({
    executeNested,
    branchId,
    command: statusChangeBody(commandId, planned, { dispositionId, businessDate }),
  });
  await recordMeasuredValues(
    { tx, executeNested, input: { commandId, requestId } },
    branchId,
    ports,
  );
  return movementResultSchema.parse(result).movementId;
}

/** The reason code always; the note after it when there is one. */
function dispositionReason(input: RejectReceiptInput): string {
  const note = input.note?.trim();
  return note ? `${input.reasonCode}: ${note}` : input.reasonCode;
}

async function refuseUnrejectable(
  tx: AppDatabase,
  branchId: string,
  input: RejectReceiptInput,
): Promise<readonly RequestOfReceipt[]> {
  // Twice: a decision to inspect more, which the first lock may wait for, adds a request to the receipt.
  await lockRequestsOfReceipt(tx, branchId, input.receipt);
  const requests = await lockRequestsOfReceipt(tx, branchId, input.receipt);
  if (requests.length === 0) {
    throw new DecisionRefusal(qualityDecisionErrors.receiptNotFound, 'receipt', [input.receipt.id]);
  }
  const releasedNumber = await findReleasedRequestNumber(
    tx,
    requests.map((request) => request.id),
  );
  if (releasedNumber !== null) {
    throw new DecisionRefusal(qualityDecisionErrors.receiptAlreadyReleased, 'receipt', [
      releasedNumber,
    ]);
  }
  return requests;
}

function loadDecidable(found: RequestToDecide | undefined): RequestToDecide {
  if (!found) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return found;
}

/** Refuses before any stock moves when a request still to decide is not ready for a decision. */
function refuseNotReady(toDecide: readonly RequestOfReceipt[]): void {
  const notReady = toDecide.find((request) => !DECIDABLE_STATES.includes(request.state));
  if (notReady) {
    throw new DecisionRefusal(qualityDecisionErrors.requestNotReady, 'receipt', [notReady.number]);
  }
}

interface RequestToReject {
  readonly request: RequestToDecide;
  readonly itemClass: string | null;
}

async function rejectOne(
  session: CommandSession<RejectReceiptInput>,
  factory: RejectReceiptFactoryInput,
  { request, itemClass }: RequestToReject,
): Promise<{ rejected: RejectedRequest; auditedRows: readonly AuditedRow[] }> {
  const planned = heldStock(request);
  const dispositionId = uuidv7();
  const movementId = await postStock(session, factory, {
    requestId: request.id,
    planned,
    dispositionId,
  });
  const state = movementId === null ? 'recorded' : 'posted';
  await insertDisposition(session.tx, session.stamp, {
    id: dispositionId,
    branchId: factory.branchId,
    requestId: request.id,
    action: REJECT_ACTION,
    state,
    reason: dispositionReason(session.input),
    movementId,
    decidedByName: session.actor.label,
    decidedOn: factory.businessDate ?? null,
  });
  await insertDispositionLines(session.tx, session.stamp, {
    dispositionId,
    branchId: factory.branchId,
    lines: planned.map(dispositionLineOf),
  });
  // Only a request that follows another has earlier rounds to look for.
  const earlierRounds =
    request.previousRequestId === null ? [] : await findEarlierRounds(session.tx, request.id);
  await appendDecisionEvent(
    session,
    { request, earlierRounds, itemClass, businessDate: factory.businessDate },
    {
      dispositionId,
      action: REJECT_ACTION,
      parts: planned.map(({ quantity }) => ({ action: REJECT_ACTION, quantity })),
    },
  );
  const decided = await markRequestDecided(session.tx, request, {
    ...session.stamp,
    version: request.version + 1,
  });
  if (!decided) {
    throw conflict();
  }
  return {
    rejected: { requestId: request.id, dispositionId, movementId },
    auditedRows: auditedDecision({
      branchId: factory.branchId,
      dispositionId,
      request,
      action: REJECT_ACTION,
      state,
      lineCount: planned.length,
      decidedOn: factory.businessDate ?? null,
    }),
  };
}

async function rejectUndecided(
  session: CommandSession<RejectReceiptInput>,
  factory: RejectReceiptFactoryInput,
  locked: readonly RequestOfReceipt[],
): Promise<{
  rejected: RejectedRequest[];
  skipped: SkippedRequest[];
  auditedRows: AuditedRow[];
}> {
  const requestIds = locked.map((request) => request.id);
  const requests = await findRequestsToDecide(session.tx, {
    requestIds,
    branchId: factory.branchId,
  });
  const byId = new Map(requests.map((request) => [request.id, request]));
  const dispositions = await findDispositionsOfRequests(session.tx, requestIds);
  const isSkipped = (request: RequestOfReceipt) =>
    dispositions.has(request.id) || request.state === CANCELLED_STATE;
  const skipped: SkippedRequest[] = locked
    .filter(isSkipped)
    .map((request) => ({ requestId: request.id, number: request.number }));
  const toDecide = locked.filter((request) => !isSkipped(request));
  refuseNotReady(toDecide);
  const rejected: RejectedRequest[] = [];
  const auditedRows: AuditedRow[] = [];
  const requestsToReject = toDecide.map(({ id }) => loadDecidable(byId.get(id)));
  const stockToReject = requestsToReject.flatMap(heldStock);
  const requestsWithStock = requestsToReject.filter((request) => heldStock(request).length > 0);
  // A single status change takes its own locks.
  if (requestsWithStock.length > 1) {
    await factory.ports.lockStockToReject(session, factory.branchId, statusLinesOf(stockToReject));
  }
  const itemClasses = await readItemClasses(
    session.tx,
    factory.ports,
    requestsToReject.map(({ itemId }) => itemId),
  );
  for (const request of requestsToReject) {
    const itemClass = itemClasses.get(request.itemId) ?? null;
    const outcome = await rejectOne(session, factory, { request, itemClass });
    rejected.push(outcome.rejected);
    auditedRows.push(...outcome.auditedRows);
  }
  await refuseUncoveredStock(session.tx, factory.ports, {
    branchId: factory.branchId,
    moved: stockToReject,
    field: 'receipt',
  });
  return { rejected, skipped, auditedRows };
}

/**
 * Rejects every request of a receipt that has no disposition yet. A posted release of any request
 * refuses the whole command. Requests already decided are left alone and listed.
 */
export function rejectReceiptCommand(
  factory: RejectReceiptFactoryInput,
): CommandDefinition<RejectReceiptInput, ReceiptRejected> {
  return {
    module: 'quality',
    name: 'reject_receipt',
    permission: { kind: 'catalogue', key: permissionKey(dispositionSave) },
    schema: rejectReceiptSchema,
    commandId: (input) => input.commandId,
    resultSchema: receiptRejectedSchema,
    handle: async (session: CommandSession<RejectReceiptInput>) => {
      const { input, tx, scope } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      const locked = await refuseUnrejectable(tx, factory.branchId, input);
      const outcome = await rejectUndecided(session, factory, locked);
      if (outcome.rejected.length === 0) {
        throw new DecisionRefusal(qualityDecisionErrors.receiptNothingToReject, 'receipt', [
          input.receipt.id,
        ]);
      }
      return {
        result: {
          commandId: input.commandId,
          rejected: outcome.rejected,
          skipped: outcome.skipped,
        },
        auditedRows: outcome.auditedRows,
      };
    },
  };
}
