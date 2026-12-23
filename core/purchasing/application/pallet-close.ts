import { permissionKey } from '@loomtiq/auth';
import {
  closePalletResultSchema,
  closePalletSchema,
  receivedUnitErrors,
  type ClosePalletInput,
  type ClosePalletResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { goodsReceiptSave } from '../domain/permissions';
import {
  countUnitsOnPallet,
  findPalletByCode,
  insertPalletClosure,
} from '../infra/received-unit-repository';
import { lockGoodsReceipt } from '../infra/unloading-repository';
import { assertBranchInScope, refuseWith } from './errors';
import { loadOpenDraft } from './goods-receipt-load';
import type { PurchasingCommandOptions } from './options';

/**
 * Closes a pallet of a draft goods receipt, so no scan can put another unit on it. A pallet exists
 * only once a unit opened it, so a code with no pallet has no unit on this receipt. It adds one
 * closure row and never changes the receipt's version. Confirm does not need closed pallets, and a
 * closed pallet is not reopened. It takes the receipt row lock, so a confirm and a close never run
 * side by side.
 */
export function closePalletCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<ClosePalletInput, ClosePalletResult> {
  return {
    module: 'purchasing',
    name: 'close_pallet',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: closePalletSchema,
    commandId: (input) => input.commandId,
    resultSchema: closePalletResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      await lockGoodsReceipt(tx, input.goodsReceiptId);
      const receipt = await loadOpenDraft(tx, input.goodsReceiptId, options.branchId);
      const pallet = await findPalletByCode(tx, receipt.id, input.palletCode);
      if (pallet === null) {
        refuseWith(receivedUnitErrors.palletNotOnReceipt, 'palletCode', input.palletCode);
      }
      if (pallet.closure !== null) {
        refuseWith(receivedUnitErrors.palletAlreadyClosed, 'palletCode', input.palletCode);
      }
      const closureId = await insertPalletClosure(tx, {
        pallet: { id: pallet.id, branchId: receipt.branchId },
        by: { id: actor.id, name: actor.label },
        stamp,
      });
      return {
        result: {
          commandId: input.commandId,
          goodsReceiptId: receipt.id,
          palletCode: pallet.code,
          unitCount: await countUnitsOnPallet(tx, pallet.id),
        },
        auditedRows: [
          {
            entity: 'goods_receipt_pallet_closure',
            entityId: closureId,
            action: 'insert',
            branchId: receipt.branchId,
            fields: [{ field: 'pallet_code', after: pallet.code }],
          },
        ],
      };
    },
  };
}
