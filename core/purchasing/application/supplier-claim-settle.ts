import { permissionKey } from '@loomtiq/auth';
import {
  settledWithGoods,
  settleSupplierClaimSchema,
  supplierClaimResultSchema,
  type SettleSupplierClaimInput,
  type SupplierClaimResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { goodsReceiptApprove } from '../domain/permissions';
import { lockGoodsReceipt } from '../infra/unloading-repository';
import {
  assertFitsOpen,
  assertGoodsAreOwed,
  assertReceiptBrought,
  holdOpenClaim,
  takeOffClaim,
} from './claim-change';
import { assertBranchInScope } from './errors';
import type { PurchasingCommandOptions } from './options';

/** Settles some or all of a claim, with the goods of a goods receipt or for a written reason. */
export function settleSupplierClaimCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<SettleSupplierClaimInput, SupplierClaimResult> {
  return {
    module: 'purchasing',
    name: 'settle_supplier_claim',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptApprove) },
    schema: settleSupplierClaimSchema,
    commandId: (input) => input.commandId,
    resultSchema: supplierClaimResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      const { settlement, quantity } = input;
      // Lock order: goods receipt, claim, as at the confirm.
      if (settlement.kind === settledWithGoods) {
        await lockGoodsReceipt(tx, settlement.goodsReceiptId);
      }
      const claim = await holdOpenClaim(tx, { ...input, branchId: options.branchId });
      assertFitsOpen(claim, quantity, 'quantity');
      if (settlement.kind === settledWithGoods) {
        assertGoodsAreOwed(claim, 'settlement.kind');
        const { goodsReceiptId } = settlement;
        await assertReceiptBrought(tx, claim, { goodsReceiptId, quantity: quantity.value });
      }
      const { left, auditedRow } = await takeOffClaim(tx, claim, {
        entry: { ...settlement, quantityValue: quantity.value, enteredByName: actor.label },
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
