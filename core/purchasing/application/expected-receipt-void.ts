import { permissionKey } from '@loomtiq/auth';
import {
  expectedReceiptResultSchema,
  purchasingCommandErrors,
  voidExpectedReceiptSchema,
  type ExpectedReceiptResult,
  type VoidExpectedReceiptInput,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { expectedReceiptCancel } from '../domain/permissions';
import {
  findExpectedReceiptForUpdate,
  voidExpectedReceiptRow,
  type ExpectedReceiptStatus,
} from '../infra/expected-receipt-repository';
import { findLiveReceiptsOf } from '../infra/read-queries';
import { assertBranchInScope, invalid, notFound, versionConflict } from './errors';
import type { PurchasingCommandOptions } from './options';

const VOIDABLE_STATUSES: readonly ExpectedReceiptStatus[] = ['draft', 'submitted'];
const VOIDED: ExpectedReceiptStatus = 'voided';

export function voidExpectedReceiptCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<VoidExpectedReceiptInput, ExpectedReceiptResult> {
  return {
    module: 'purchasing',
    name: 'void_expected_receipt',
    permission: { kind: 'catalogue', key: permissionKey(expectedReceiptCancel) },
    schema: voidExpectedReceiptSchema,
    commandId: (input) => input.commandId,
    resultSchema: expectedReceiptResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      const receipt = await findExpectedReceiptForUpdate(tx, input.expectedReceiptId);
      if (!receipt) {
        throw notFound('Expected receipt', input.expectedReceiptId);
      }
      if (receipt.status === VOIDED) {
        throw invalid('expectedReceiptId', purchasingCommandErrors.expectedReceiptVoided.message);
      }
      if (!VOIDABLE_STATUSES.some((status) => status === receipt.status)) {
        throw invalid('expectedReceiptId', `The expected receipt is already ${receipt.status}.`);
      }
      const [receiving] = await findLiveReceiptsOf(tx, [receipt.id]);
      if (receiving) {
        throw invalid(
          'expectedReceiptId',
          `${purchasingCommandErrors.expectedReceiptInUse.message} Goods receipt ${receiving.number ?? receiving.id} names it.`,
        );
      }
      if (receipt.version !== input.expectedVersion) {
        throw versionConflict(receipt);
      }
      const written = await voidExpectedReceiptRow(tx, { current: receipt, stamp });
      if (written === 'conflict') {
        throw versionConflict(receipt);
      }
      return {
        result: {
          commandId: input.commandId,
          expectedReceiptId: receipt.id,
          version: receipt.version + 1,
        },
        auditedRows: [
          {
            entity: 'expected_receipt',
            entityId: receipt.id,
            action: 'update',
            branchId: options.branchId,
            fields: [
              { field: 'status', before: receipt.status, after: VOIDED },
              { field: 'reason', after: input.reason },
            ],
          },
        ],
      };
    },
  };
}
