import { permissionKey } from '@loomtiq/auth';
import {
  closeExpectedReceiptRestResultSchema,
  closeExpectedReceiptRestSchema,
  purchasingCommandErrors,
  type CloseExpectedReceiptRestInput,
  type CloseExpectedReceiptRestResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import type { AuditedRow, CommandDefinition } from '@loomtiq/write';
import { goodsReceiptSave } from '../domain/permissions';
import {
  findExpectedReceiptForUpdate,
  type ExpectedReceiptRecord,
} from '../infra/expected-receipt-repository';
import { findOpenDraftId } from '../infra/goods-receipt-repository';
import { insertClosures, type ClosureRecord } from '../infra/line-closure-repository';
import { findProgressOf } from '../infra/line-progress-repository';
import { recordClaimsOfClosures } from './claim-record';
import { assertBranchInScope, invalid, notFound, refuseWith, versionConflict } from './errors';
import { recomputeExpectedReceiptProgress } from './line-progress';
import type { DatedCommandOptions } from './options';
import { readRestClosureReasons } from './read-rest-closure-reasons';
import { assertRestClosable } from './rest-closure-check';

const FIELD = 'expectedReceiptId';

/**
 * Reads the stored progress, not `readStillExpected`, which answers the declared quantities when no
 * part is confirmed. No progress means nothing to close: a delivery nobody received is voided.
 */
async function assertSomethingStillExpected(tx: AppDatabase, id: string): Promise<void> {
  const progress = await findProgressOf(tx, id);
  if (progress.every((line) => compareDecimal(line.stillExpectedValue, '0') === 0)) {
    refuseWith(purchasingCommandErrors.nothingStillExpected, FIELD);
  }
}

/** The expected receipt, held until the end of the command, when its rest can be closed now. */
async function holdClosable(
  tx: AppDatabase,
  { expectedReceiptId, expectedVersion }: CloseExpectedReceiptRestInput,
  branchId: string,
): Promise<ExpectedReceiptRecord> {
  const receipt = await findExpectedReceiptForUpdate(tx, expectedReceiptId);
  if (!receipt || receipt.branchId !== branchId) {
    throw notFound('Expected receipt', expectedReceiptId);
  }
  if (receipt.status === 'voided') {
    refuseWith(purchasingCommandErrors.expectedReceiptVoided, FIELD);
  }
  if (receipt.status === 'draft') {
    throw invalid(FIELD, 'The expected receipt is still a draft.');
  }
  const openDraftId = await findOpenDraftId(tx, receipt.id);
  if (openDraftId !== null) {
    refuseWith(
      purchasingCommandErrors.expectedReceiptInUse,
      FIELD,
      `goods receipt ${openDraftId} is still a draft`,
    );
  }
  await assertSomethingStillExpected(tx, receipt.id);
  if (receipt.version !== expectedVersion) {
    throw versionConflict(receipt);
  }
  return receipt;
}

function closureAudit(closure: ClosureRecord): AuditedRow {
  return {
    entity: 'expected_receipt_line_closure',
    entityId: closure.id,
    action: 'insert',
    branchId: closure.branchId,
    fields: [
      { field: 'expected_receipt_line_id', after: closure.expectedReceiptLineId },
      { field: 'quantity_value', after: closure.quantityValue },
      { field: 'unit', after: closure.unit },
      { field: 'decision', after: closure.decision },
      { field: 'reason_code', after: closure.reasonCode },
      { field: 'note', after: closure.note },
      { field: 'needed_approval', after: closure.neededApproval },
      { field: 'closed_on', after: closure.closedOn },
    ],
  };
}

/** Closes what will not come of a delivery received in parts. It changes no goods receipt and no order line. */
export function closeExpectedReceiptRestCommand(
  options: DatedCommandOptions,
): CommandDefinition<CloseExpectedReceiptRestInput, CloseExpectedReceiptRestResult> {
  return {
    module: 'purchasing',
    name: 'close_expected_receipt_rest',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: closeExpectedReceiptRestSchema,
    commandId: (input) => input.commandId,
    resultSchema: closeExpectedReceiptRestResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      const receipt = await holdClosable(tx, input, options.branchId);
      const { rows: reasons } = readRestClosureReasons(options.ports);
      const { neededApproval } = await assertRestClosable(
        tx,
        { ...input, branchId: options.branchId, reasons },
        { granted: options.granted, actorId: stamp.actorId },
      );
      const closures = await insertClosures(tx, {
        expectedReceipt: receipt,
        lines: input.lines.map(({ quantity, ...line }) => ({
          ...line,
          quantityValue: quantity.value,
          unit: quantity.unit,
        })),
        neededApproval,
        closedOn: options.businessDate,
        stamp,
      });
      const claimAudit = await recordClaimsOfClosures(tx, {
        expectedReceipt: receipt,
        closures,
        claimedOn: options.businessDate,
        stamp,
      });
      const progress = await recomputeExpectedReceiptProgress(tx, {
        expectedReceiptId: receipt.id,
        version: receipt.version,
        stamp,
      });
      if (progress.status !== 'received') {
        throw new Error(
          `Expected receipt ${receipt.id} is ${progress.status} after its rest was closed.`,
        );
      }
      return {
        result: {
          commandId: input.commandId,
          expectedReceiptId: receipt.id,
          version: receipt.version + 1,
          status: progress.status,
        },
        auditedRows: [...closures.map(closureAudit), ...progress.auditedRows, ...claimAudit],
      };
    },
  };
}
