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
import { uuidv7 } from '@loomtiq/db';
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
  findRequestToDecide,
  insertDisposition,
  markRequestDecided,
  type RequestToDecide,
} from '../infra/disposition-repository';
import type { QualityPorts } from './ports';

const DECIDABLE_STATES = ['ready', 'awaiting_decision'];
const STATUS_CHANGE_PURPOSE = 'change-status';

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

function statusChangeBody(
  input: DecideDispositionInput,
  request: RequestToDecide & { stockKeyId: string },
  context: { dispositionId: string; businessDate: string },
): ChangeStatusCommand {
  const target = STOCK_TARGETS[input.action];
  return {
    commandId: deriveCommandId(input.commandId, STATUS_CHANGE_PURPOSE),
    businessDate: context.businessDate,
    reasonCode: target.reasonCode,
    dispositionId: context.dispositionId,
    lines: [
      {
        stockKeyId: request.stockKeyId,
        quantity: { value: request.lotValue, unit: request.lotUnit },
        toStatus: target.toStatus,
        toStatusReason: target.toStatusReason,
      },
    ],
  };
}

/** Moves the held stock through inventory. Null when the lot has no stock key to move. */
async function postStock(
  session: CommandSession<DecideDispositionInput>,
  factory: DecideDispositionFactoryInput,
  decision: { request: RequestToDecide; dispositionId: string },
): Promise<string | null> {
  const { request, dispositionId } = decision;
  if (request.stockKeyId === null) {
    return null;
  }
  const businessDate = factory.businessDate ?? session.stamp.at.toISOString().slice(0, 10);
  const result = await factory.ports.changeStockStatus({
    executeNested: session.executeNested,
    branchId: factory.branchId,
    command: statusChangeBody(
      session.input,
      { ...request, stockKeyId: request.stockKeyId },
      { dispositionId, businessDate },
    ),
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
      const request = loadDecidable(await findRequestToDecide(tx, input.requestId), input);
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
