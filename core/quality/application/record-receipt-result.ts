import {
  qualityDecisionErrors,
  receiptFailVerdict,
  receiptResultRecordedSchema,
  recordReceiptResultSchema,
  type ReceiptResultRecorded,
  type RecordReceiptResultInput,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  isUniqueViolation,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
  type WriteStamp,
} from '@loomtiq/write';
import { dispositionSave } from '../domain/permissions';
import {
  findReceiptResult,
  findReleasedRequestNumber,
  insertReceiptResult,
  lockRequestsOfReceipt,
  type NewReceiptResult,
} from '../infra/receipt-result-repository';
import { DecisionRefusal } from './decision-refusal';

export interface RecordReceiptResultFactoryInput {
  /** The principal's active branch; the body carries no branch (the write path strips scope keys). */
  readonly branchId: string;
}

function auditedReceiptResult(input: {
  branchId: string;
  resultId: string;
  command: RecordReceiptResultInput;
}): readonly AuditedRow[] {
  const { command } = input;
  return [
    {
      entity: 'receipt_result',
      entityId: input.resultId,
      action: 'insert',
      branchId: input.branchId,
      fields: [
        { field: 'source_module', after: command.receipt.module },
        { field: 'source_type', after: command.receipt.type },
        { field: 'source_id', after: command.receipt.id },
        { field: 'verdict', after: command.verdict },
        { field: 'reason_code', after: command.reasonCode },
      ],
    },
  ];
}

async function refuseUnrecordable(
  tx: AppDatabase,
  branchId: string,
  input: RecordReceiptResultInput,
): Promise<void> {
  const requests = await lockRequestsOfReceipt(tx, branchId, input.receipt);
  if (requests.length === 0) {
    throw new DecisionRefusal(qualityDecisionErrors.receiptNotFound, 'receipt', [input.receipt.id]);
  }
  if (await findReceiptResult(tx, branchId, input.receipt)) {
    throw new DecisionRefusal(qualityDecisionErrors.receiptResultExists, 'receipt', [
      input.receipt.id,
    ]);
  }
  if (input.verdict !== receiptFailVerdict) {
    return;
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
}

/** A record that lost a race with another record of the same receipt is that same refusal. */
async function storeReceiptResult(
  tx: AppDatabase,
  stamp: WriteStamp,
  row: NewReceiptResult,
): Promise<void> {
  try {
    await insertReceiptResult(tx, stamp, row);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new DecisionRefusal(qualityDecisionErrors.receiptResultExists, 'receipt', [
        row.sourceId,
      ]);
    }
    throw error;
  }
}

/**
 * Records one pass or fail for a whole receipt. A fail is refused once any request of that
 * receipt has a posted release; a pass is always allowed. History never changes, so a second
 * record is refused.
 */
export function recordReceiptResultCommand(
  factory: RecordReceiptResultFactoryInput,
): CommandDefinition<RecordReceiptResultInput, ReceiptResultRecorded> {
  return {
    module: 'quality',
    name: 'record_receipt_result',
    permission: { kind: 'catalogue', key: permissionKey(dispositionSave) },
    schema: recordReceiptResultSchema,
    commandId: (input) => input.commandId,
    resultSchema: receiptResultRecordedSchema,
    handle: async (session: CommandSession<RecordReceiptResultInput>) => {
      const { input, tx, stamp, scope, actor } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      await refuseUnrecordable(tx, factory.branchId, input);
      const resultId = uuidv7();
      await storeReceiptResult(tx, stamp, {
        id: resultId,
        branchId: factory.branchId,
        sourceModule: input.receipt.module,
        sourceType: input.receipt.type,
        sourceId: input.receipt.id,
        verdict: input.verdict,
        reasonCode: input.reasonCode,
        note: input.note,
        recordedByName: actor.label,
      });
      return {
        result: { commandId: input.commandId, receiptResultId: resultId, verdict: input.verdict },
        auditedRows: auditedReceiptResult({
          branchId: factory.branchId,
          resultId,
          command: input,
        }),
      };
    },
  };
}
