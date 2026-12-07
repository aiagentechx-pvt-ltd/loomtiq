import { permissionKey } from '@loomtiq/auth';
import {
  discardGoodsReceiptDraftSchema,
  goodsReceiptResultSchema,
  type DiscardGoodsReceiptDraftInput,
  type GoodsReceiptResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { goodsReceiptCancel } from '../domain/permissions';
import { moveGoodsReceipt } from '../infra/goods-receipt-repository';
import { commandBusinessDate } from './command-business-date';
import { assertBranchInScope } from './errors';
import { loadDraft, staleDraft } from './goods-receipt-load';
import type { PurchasingCommandOptions } from './options';

export function discardGoodsReceiptDraftCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<DiscardGoodsReceiptDraftInput, GoodsReceiptResult> {
  return {
    module: 'purchasing',
    name: 'discard_goods_receipt_draft',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptCancel) },
    schema: discardGoodsReceiptDraftSchema,
    commandId: (input) => input.commandId,
    resultSchema: goodsReceiptResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      const businessDate = await commandBusinessDate(options);
      const receipt = await loadDraft(tx, input.goodsReceiptId, input.expectedVersion);
      const written = await moveGoodsReceipt(tx, {
        current: receipt,
        change: { status: 'discarded' },
        stamp,
      });
      if (written === 'conflict') {
        throw staleDraft(receipt);
      }
      return {
        result: {
          commandId: input.commandId,
          goodsReceiptId: receipt.id,
          version: receipt.version + 1,
          status: 'discarded',
          movementId: null,
        },
        auditedRows: [
          {
            entity: 'goods_receipt',
            entityId: receipt.id,
            action: 'update',
            branchId: receipt.branchId,
            fields: [
              { field: 'status', before: receipt.status, after: 'discarded' },
              { field: 'business_date', after: businessDate },
              { field: 'reason', after: input.reason },
            ],
          },
        ],
      };
    },
  };
}
