import {
  decideDispositionSchema,
  dispositionResultSchema,
  movementResultSchema,
  qualityDecisionErrors,
  receiptFailVerdict,
  type ChangeStatusCommand,
  type DecideDispositionInput,
  type DispositionResult,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  deriveCommandId,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { dispositionSave } from '../domain/permissions';
import {
  awaitsRetest,
  lockOpenRequestsOfStock,
  type ReleaseToCheck,
} from '../infra/adjusted-lot-queries';
import { findRequestVerdicts } from '../infra/inspection-queries';
import { findEarlierRounds, type EarlierRound } from '../infra/round-queries';
import { findReceiptResult, receiptOf } from '../infra/receipt-result-repository';
import { GOODS_RECEIPT_SOURCE, PRODUCTION_OUTPUT_SOURCE } from '../infra/schema';
import {
  ADJUST_ACTION,
  findRequestsToDecide,
  findRequestToDecide,
  insertDisposition,
  insertDispositionLines,
  markRequestDecided,
  type NewDispositionLine,
  type RequestToDecide,
} from '../infra/disposition-repository';
import { DecisionRefusal } from './decision-refusal';
import { auditedDecision, heldStock, type HeldStock } from './disposition-support';
import { recordMeasuredValues } from './measured-attributes';
import type { QualityPorts } from './ports';
import { refuseReleaseOfSharedStock } from './shared-stock';
import { refuseShortStock, refuseUncoveredStock } from './uncovered-stock';

const INSPECTED_STATE = 'awaiting_decision';
const DECIDABLE_STATES = ['ready', INSPECTED_STATE];
const STATUS_CHANGE_PURPOSE = 'change-status';
const ADJUST_OUTPUT_ONLY_MESSAGE =
  'Only a lot of production output can be adjusted, and this request has another source.';
const ADJUST_WHOLE_LOT_MESSAGE = 'A lot is adjusted as a whole, not with other actions.';
const INSPECT_ADJUSTED_STOCK_MESSAGE =
  'This stock was held for an adjustment. Inspect it again before you release it.';
const PARTIAL_RELEASE = 'partial_release';
const PARTIAL_REASON_CODE = 'quality_partial';

export interface DecideDispositionFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly companyId: string;
  /** The branch's business date. Without one the stock moves on the date of the stamp in UTC, and the decision keeps no date. */
  readonly businessDate?: string;
  readonly ports: Pick<
    QualityPorts,
    | 'changeStockStatus'
    | 'findUncoveredStock'
    | 'findShortStock'
    | 'standards'
    | 'recordMeasuredAttributes'
  >;
}

/** What each action that moves stock does to the held stock. */
const STOCK_TARGETS = {
  release: { reasonCode: 'quality_release', toStatus: 'available', toStatusReason: null },
  reject: { reasonCode: 'quality_reject', toStatus: 'blocked', toStatusReason: 'rejected' },
} as const;

function refuseField(field: string, message: string): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

function refuseOutsideScope(scope: CommandSession<unknown>['scope'], branchId: string): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
  }
}

function conflict(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

function loadDecidable(found: RequestToDecide | null, input: DecideDispositionInput) {
  if (!found) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (found.version !== input.expectedRequestVersion) {
    throw conflict();
  }
  if (!DECIDABLE_STATES.includes(found.state)) {
    refuseField('requestId', qualityDecisionErrors.requestNotReady.message);
  }
  return found;
}

/**
 * The rounds of inspection before this request's own. A further round is decided only after its own
 * inspection, whose lot result covers every round: otherwise a failed lot could be released from its
 * follow-up at once. A request that follows nothing may be decided without an inspection.
 */
async function loadEarlierRounds(
  tx: AppDatabase,
  request: RequestToDecide,
): Promise<readonly EarlierRound[]> {
  if (request.previousRequestId === null) {
    return [];
  }
  const rounds = await findEarlierRounds(tx, request.id);
  if (rounds.length > 0 && request.state !== INSPECTED_STATE) {
    refuseField('requestId', qualityDecisionErrors.requestNotReady.message);
  }
  return rounds;
}

/**
 * Makes this decision wait for another one on the same lot, before it takes the request's own lock:
 * taking the locks in two steps could deadlock. A received lot takes only its own lock: an adjustment
 * on its stock key locks that row too, so those two still run one after the other.
 */
async function waitForDecisionsOnLot(
  tx: AppDatabase,
  branchId: string,
  requestId: string,
): Promise<void> {
  const [request] = await findRequestsToDecide(tx, { requestIds: [requestId], branchId });
  if (request !== undefined && request.source !== GOODS_RECEIPT_SOURCE) {
    await lockOpenRequestsOfStock(tx, request);
  }
}

async function loadRequest(tx: AppDatabase, branchId: string, input: DecideDispositionInput) {
  await waitForDecisionsOnLot(tx, branchId, input.requestId);
  return loadDecidable(
    await findRequestToDecide(tx, { requestId: input.requestId, branchId }),
    input,
  );
}

type UnitAction = DecideDispositionInput['action'];
type DecisionAction = UnitAction | typeof PARTIAL_RELEASE;

interface PlannedStock extends HeldStock {
  readonly action: UnitAction;
}

/** Planned stock that a decision takes off its key; `adjust` leaves it where it is. */
interface MovedLine extends HeldStock {
  readonly action: keyof typeof STOCK_TARGETS;
}

const isMoved = (line: PlannedStock): line is PlannedStock & MovedLine =>
  line.action !== ADJUST_ACTION;

/** Each key's action is its own entry or the default; an entry for a key the request lacks is refused. */
function planStock(held: readonly HeldStock[], input: DecideDispositionInput): PlannedStock[] {
  // The same id in another letter case is the same stock key, as in the contract.
  const ownActions = new Map(
    input.unitActions.map((entry) => [entry.stockKeyId.toLowerCase(), entry.action]),
  );
  const heldKeys = new Set(held.map((line) => line.stockKeyId.toLowerCase()));
  if ([...ownActions.keys()].some((stockKeyId) => !heldKeys.has(stockKeyId))) {
    throw new DecisionRefusal(qualityDecisionErrors.unitNotInRequest, 'unitActions');
  }
  return held.map((line) => ({
    ...line,
    action: ownActions.get(line.stockKeyId.toLowerCase()) ?? input.action,
  }));
}

/** The one action when every key agrees, `partial_release` when they differ. */
function decisionAction(planned: readonly PlannedStock[], input: DecideDispositionInput) {
  const actions = new Set(planned.map((line) => line.action));
  if (actions.size > 1) {
    return PARTIAL_RELEASE;
  }
  return actions.values().next().value ?? input.action;
}

/**
 * Only a lot of production output is adjusted, and only as a whole: a decision that mixes actions
 * is stored as a partial release, which an adjustment is not. The lot need not have failed: nothing
 * is released, so an inspector may hold back a lot nobody tested yet.
 */
function assertAdjustable(
  request: RequestToDecide,
  planned: readonly PlannedStock[],
  action: DecisionAction,
): void {
  if (action !== ADJUST_ACTION && !planned.some((line) => line.action === ADJUST_ACTION)) {
    return;
  }
  if (request.source !== PRODUCTION_OUTPUT_SOURCE) {
    refuseField('action', `${ADJUST_OUTPUT_ONLY_MESSAGE} (${request.source})`);
  }
  if (action !== ADJUST_ACTION) {
    refuseField('unitActions', ADJUST_WHOLE_LOT_MESSAGE);
  }
}

/**
 * A failed lot releases no unit, not even a passed one: a partial release of a failed lot is a
 * concession, which needs approval and is not built (ADR-0026 decisions 6 and 8). A failed unit is
 * refused, whatever round it failed in, only when it is itself released; rejecting it is what a split is for. Reject is never
 * blocked, and a request with no inspection has no result to refuse on, unless its stock was adjusted.
 */
async function assertReleasable(
  tx: AppDatabase,
  decision: {
    request: RequestToDecide;
    earlierRounds: readonly EarlierRound[];
    planned: readonly PlannedStock[];
  },
  input: DecideDispositionInput,
): Promise<void> {
  const { request, earlierRounds, planned } = decision;
  const released = planned.filter((line) => line.action === 'release');
  const releasesNothing = planned.length > 0 ? released.length === 0 : input.action !== 'release';
  if (releasesNothing) {
    return;
  }
  await refuseFailedReceipt(tx, request);
  const verdicts = await findRequestVerdicts(tx, request.id, earlierRounds);
  if (verdicts.lotFailed) {
    throw new DecisionRefusal(qualityDecisionErrors.lotResultFailed, 'action');
  }
  const failedKeys = new Set(verdicts.failedStockKeyIds);
  if (released.some((line) => failedKeys.has(line.stockKeyId))) {
    throw new DecisionRefusal(qualityDecisionErrors.unitResultFailed, 'action');
  }
  await refuseAdjustedStock(tx, request, {
    stockKeyIds: released.map((line) => line.stockKeyId),
    firstLotResultId: verdicts.firstLotResultId,
  });
}

/** Stock that was held for an adjustment needs a new result: releasing it untested is a concession. */
async function refuseAdjustedStock(
  tx: AppDatabase,
  request: RequestToDecide,
  release: ReleaseToCheck,
): Promise<void> {
  if (await awaitsRetest(tx, request, release)) {
    refuseField('action', `${INSPECT_ADJUSTED_STOCK_MESSAGE} (${request.lotCode})`);
  }
}

/** A failed receipt releases no request of that receipt. Reject stays allowed. Manual requests have no receipt. */
async function refuseFailedReceipt(tx: AppDatabase, request: RequestToDecide): Promise<void> {
  const receipt = receiptOf(request);
  if (receipt === null) {
    return;
  }
  const stored = await findReceiptResult(tx, request.branchId, receipt);
  if (stored?.verdict === receiptFailVerdict) {
    throw new DecisionRefusal(qualityDecisionErrors.receiptResultFailed, 'action', [receipt.id]);
  }
}

function planDecision(request: RequestToDecide, input: DecideDispositionInput) {
  const planned = planStock(heldStock(request), input);
  const action = decisionAction(planned, input);
  assertAdjustable(request, planned, action);
  return { planned, action };
}

function dispositionLineOf(line: PlannedStock): NewDispositionLine {
  return {
    stockKeyId: line.stockKeyId,
    handlingUnitCode: line.handlingUnitCode,
    action: line.action,
    quantityValue: line.quantity.value,
    quantityUnit: line.quantity.unit,
  };
}

/** The reason code all the moved stock shares, or the one of a split decision. */
function reasonCodeOf(moved: readonly MovedLine[]): string {
  const reasonCodes = new Set(moved.map((line) => STOCK_TARGETS[line.action].reasonCode));
  const [sharedReasonCode = PARTIAL_REASON_CODE] = reasonCodes;
  return reasonCodes.size > 1 ? PARTIAL_REASON_CODE : sharedReasonCode;
}

function statusChangeBody(
  input: DecideDispositionInput,
  moved: readonly MovedLine[],
  context: { dispositionId: string; businessDate: string },
): ChangeStatusCommand {
  return {
    commandId: deriveCommandId(input.commandId, STATUS_CHANGE_PURPOSE),
    businessDate: context.businessDate,
    reasonCode: reasonCodeOf(moved),
    dispositionId: context.dispositionId,
    lines: moved.map((line) => ({
      stockKeyId: line.stockKeyId,
      quantity: line.quantity,
      toStatus: STOCK_TARGETS[line.action].toStatus,
      toStatusReason: STOCK_TARGETS[line.action].toStatusReason,
    })),
  };
}

interface DecisionToPost {
  readonly moved: readonly MovedLine[];
  readonly dispositionId: string;
}

/** Moves the stock through inventory. Null when the decision moves none. */
async function changeHeldStock(
  session: CommandSession<DecideDispositionInput>,
  factory: DecideDispositionFactoryInput,
  decision: DecisionToPost,
): Promise<string | null> {
  const { moved, dispositionId } = decision;
  if (moved.length === 0) {
    return null;
  }
  const businessDate = factory.businessDate ?? session.stamp.at.toISOString().slice(0, 10);
  const result = await factory.ports.changeStockStatus({
    executeNested: session.executeNested,
    branchId: factory.branchId,
    command: statusChangeBody(session.input, moved, { dispositionId, businessDate }),
  });
  return movementResultSchema.parse(result).movementId;
}

/** Moves the stock, then hands on what was measured on it. Returns the movement's id, if stock moved. */
async function postStock(
  session: CommandSession<DecideDispositionInput>,
  factory: DecideDispositionFactoryInput,
  decision: DecisionToPost,
): Promise<string | null> {
  const movementId = await changeHeldStock(session, factory, decision);
  if (movementId !== null) {
    await recordMeasuredValues(session, factory.branchId, factory.ports);
  }
  return movementId;
}

/**
 * Marks the request decided, then refuses the decision if it released stock another request still
 * holds or waits for, or left stock on hold nobody asks about.
 */
async function markDecidedAndCheckStock(
  { tx, stamp }: CommandSession<DecideDispositionInput>,
  { branchId, ports }: DecideDispositionFactoryInput,
  { request, moved }: { request: RequestToDecide; moved: readonly MovedLine[] },
): Promise<void> {
  if (!(await markRequestDecided(tx, request, { ...stamp, version: request.version + 1 }))) {
    throw conflict();
  }
  const field = 'requestId';
  const released = moved.filter((line) => line.action === 'release');
  await refuseReleaseOfSharedStock(
    tx,
    request,
    released.map((line) => line.stockKeyId),
  );
  await refuseUncoveredStock(tx, ports, { branchId, moved, field });
  await refuseShortStock(tx, ports, { branchId, moved: released, field });
}

export function decideDispositionCommand(
  factory: DecideDispositionFactoryInput,
): CommandDefinition<DecideDispositionInput, DispositionResult> {
  return {
    module: 'quality',
    name: 'decide_disposition',
    permission: { kind: 'catalogue', key: permissionKey(dispositionSave) },
    schema: decideDispositionSchema,
    commandId: (input) => input.commandId,
    resultSchema: dispositionResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, scope, actor } = session;
      refuseOutsideScope(scope, factory.branchId);
      const request = await loadRequest(tx, factory.branchId, input);
      const earlierRounds = await loadEarlierRounds(tx, request);
      const { planned, action } = planDecision(request, input);
      await assertReleasable(tx, { request, earlierRounds, planned }, input);
      const moved = planned.filter(isMoved);
      const dispositionId = uuidv7();
      const movementId = await postStock(session, factory, { moved, dispositionId });
      const state = movementId === null ? 'recorded' : 'posted';
      await insertDisposition(tx, stamp, {
        id: dispositionId,
        branchId: factory.branchId,
        requestId: request.id,
        action,
        state,
        reason: input.reason,
        movementId,
        decidedByName: actor.label,
        decidedOn: factory.businessDate ?? null,
      });
      await insertDispositionLines(tx, stamp, {
        dispositionId,
        branchId: factory.branchId,
        lines: planned.map(dispositionLineOf),
      });
      await markDecidedAndCheckStock(session, factory, { request, moved });
      return {
        result: {
          commandId: input.commandId,
          dispositionId,
          version: stamp.version,
          state,
          movementId,
          followUpRequestId: null,
        },
        auditedRows: auditedDecision({
          branchId: factory.branchId,
          dispositionId,
          request,
          action,
          state,
          lineCount: planned.length,
          decidedOn: factory.businessDate ?? null,
        }),
      };
    },
  };
}
