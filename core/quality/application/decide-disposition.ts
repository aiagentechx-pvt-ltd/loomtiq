import {
  decideDispositionSchema,
  dispositionResultSchema,
  movementResultSchema,
  qualityDecisionErrors,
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
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { dispositionSave } from '../domain/permissions';
import { findRequestVerdicts } from '../infra/inspection-queries';
import {
  findRequestToDecide,
  insertDisposition,
  markRequestDecided,
  type RequestToDecide,
} from '../infra/disposition-repository';
import { DecisionRefusal } from './decision-refusal';
import type { QualityPorts } from './ports';

const DECIDABLE_STATES = ['ready', 'awaiting_decision'];
const STATUS_CHANGE_PURPOSE = 'change-status';
const UNIT_ACTIONS_NOT_YET =
  'Deciding unit by unit is not available yet. Decide the whole lot, or leave the unit actions out.';

export interface DecideDispositionFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly companyId: string;
  /** The branch's business date. Without one, the date of the stamp in UTC. */
  readonly businessDate?: string;
  readonly ports: Pick<QualityPorts, 'changeStockStatus'>;
}

/** What each action does to the held stock. */
const STOCK_TARGETS = {
  release: { reasonCode: 'quality_release', toStatus: 'available', toStatusReason: null },
  reject: { reasonCode: 'quality_reject', toStatus: 'blocked', toStatusReason: 'rejected' },
} as const;

function conflict(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

/**
 * The contract takes unit actions before this command can act on them (#952). Ignoring them would
 * release units the inspector rejected, so they are refused.
 */
function assertWholeLot(input: DecideDispositionInput): void {
  if (input.unitActions.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field: 'unitActions', message: UNIT_ACTIONS_NOT_YET }],
    });
  }
}

function loadDecidable(found: RequestToDecide | null, input: DecideDispositionInput) {
  if (!found) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (found.version !== input.expectedRequestVersion) {
    throw conflict();
  }
  if (!DECIDABLE_STATES.includes(found.state)) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field: 'requestId', message: qualityDecisionErrors.requestNotReady.message }],
    });
  }
  return found;
}

/**
 * A failed lot is never released without a concession, and a failed unit is not released with its
 * lot until a decision can split them (#952). Reject is never blocked, and a request with no
 * inspection has no result to refuse on.
 */
async function assertReleasable(
  tx: AppDatabase,
  request: RequestToDecide,
  input: DecideDispositionInput,
): Promise<void> {
  if (input.action !== 'release') {
    return;
  }
  const verdicts = await findRequestVerdicts(tx, request.id);
  if (verdicts.lotFailed) {
    throw new DecisionRefusal(qualityDecisionErrors.lotResultFailed, 'action');
  }
  if (verdicts.unitFailed) {
    throw new DecisionRefusal(qualityDecisionErrors.unitResultFailed, 'action');
  }
}

interface HeldStock {
  readonly stockKeyId: string;
  readonly quantity: { value: string; unit: string };
}

/** Key rows win over the column; a request with neither holds nothing to move. */
function heldStock(request: RequestToDecide): readonly HeldStock[] {
  if (request.stockKeys.length > 0) {
    return request.stockKeys.map((key) => ({
      stockKeyId: key.stockKeyId,
      quantity: { value: key.quantityValue, unit: key.quantityUnit },
    }));
  }
  if (request.stockKeyId === null) {
    return [];
  }
  return [
    {
      stockKeyId: request.stockKeyId,
      quantity: { value: request.lotValue, unit: request.lotUnit },
    },
  ];
}

function statusChangeBody(
  input: DecideDispositionInput,
  held: readonly HeldStock[],
  context: { dispositionId: string; businessDate: string },
): ChangeStatusCommand {
  const target = STOCK_TARGETS[input.action];
  return {
    commandId: deriveCommandId(input.commandId, STATUS_CHANGE_PURPOSE),
    businessDate: context.businessDate,
    reasonCode: target.reasonCode,
    dispositionId: context.dispositionId,
    lines: held.map((line) => ({
      ...line,
      toStatus: target.toStatus,
      toStatusReason: target.toStatusReason,
    })),
  };
}

/** Moves every held stock key through inventory. Null when the request holds no stock key. */
async function postStock(
  session: CommandSession<DecideDispositionInput>,
  factory: DecideDispositionFactoryInput,
  decision: { request: RequestToDecide; dispositionId: string },
): Promise<string | null> {
  const { request, dispositionId } = decision;
  const held = heldStock(request);
  if (held.length === 0) {
    return null;
  }
  const businessDate = factory.businessDate ?? session.stamp.at.toISOString().slice(0, 10);
  const result = await factory.ports.changeStockStatus({
    executeNested: session.executeNested,
    branchId: factory.branchId,
    command: statusChangeBody(session.input, held, { dispositionId, businessDate }),
  });
  return movementResultSchema.parse(result).movementId;
}

function auditedDecision(input: {
  branchId: string;
  dispositionId: string;
  request: RequestToDecide;
  action: string;
  state: string;
}): readonly AuditedRow[] {
  const { branchId, dispositionId, request } = input;
  return [
    {
      entity: 'disposition',
      entityId: dispositionId,
      action: 'insert',
      branchId,
      fields: [
        { field: 'request_id', after: request.id },
        { field: 'action', after: input.action },
        { field: 'state', after: input.state },
      ],
    },
    {
      entity: 'inspection_request',
      entityId: request.id,
      action: 'update',
      branchId,
      fields: [{ field: 'state', before: request.state, after: 'decided' }],
    },
  ];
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
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      assertWholeLot(input);
      const request = loadDecidable(await findRequestToDecide(tx, input.requestId), input);
      await assertReleasable(tx, request, input);
      const dispositionId = uuidv7();
      const movementId = await postStock(session, factory, { request, dispositionId });
      const state = movementId === null ? 'recorded' : 'posted';
      await insertDisposition(tx, stamp, {
        id: dispositionId,
        branchId: factory.branchId,
        requestId: request.id,
        action: input.action,
        state,
        reason: input.reason,
        movementId,
        decidedByName: actor.label,
      });
      if (!(await markRequestDecided(tx, request, { ...stamp, version: request.version + 1 }))) {
        throw conflict();
      }
      return {
        result: {
          commandId: input.commandId,
          dispositionId,
          version: stamp.version,
          state,
          movementId,
        },
        auditedRows: auditedDecision({
          branchId: factory.branchId,
          dispositionId,
          request,
          action: input.action,
          state,
        }),
      };
    },
  };
}
