import { permissionKey } from '@loomtiq/auth';
import {
  supplierClaimResultSchema,
  withdrawSupplierClaimSchema,
  type SupplierClaimResult,
  type WithdrawSupplierClaimInput,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { goodsReceiptApprove } from '../domain/permissions';
import { holdOpenClaim, takeOffClaim } from './claim-change';
import { assertBranchInScope } from './errors';
import type { PurchasingCommandOptions } from './options';

/** Withdraws all that is still open of a claim, for a written reason. */
export function withdrawSupplierClaimCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<WithdrawSupplierClaimInput, SupplierClaimResult> {
  return {
    module: 'purchasing',
    name: 'withdraw_supplier_claim',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptApprove) },
    schema: withdrawSupplierClaimSchema,
    commandId: (input) => input.commandId,
    resultSchema: supplierClaimResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      const claim = await holdOpenClaim(tx, { ...input, branchId: options.branchId });
      const { left, auditedRow } = await takeOffClaim(tx, claim, {
        entry: {
          kind: 'withdrawn',
          quantityValue: claim.openValue,
          reason: input.reason,
          enteredByName: actor.label,
        },
        stamp,
      });
      return {
        result: {
          commandId: input.commandId,
          claimId: claim.id,
          version: claim.version + 1,
          status: left.status,
          openQuantity: { value: left.open, unit: claim.unit },
        },
        auditedRows: [auditedRow],
      };
    },
  };
}
