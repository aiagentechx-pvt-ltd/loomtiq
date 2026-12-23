import { permissionKey } from '@loomtiq/auth';
import {
  purchasingCommandErrors,
  recordUnloadingSchema,
  unloadingResultSchema,
  type RecordUnloadingInput,
  type UnloadingResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { goodsReceiptSave } from '../domain/permissions';
import { deriveUnloading, moveUnloading } from '../domain/unloading-state';
import {
  findUnloadingEvents,
  insertUnloadingEvent,
  lockGoodsReceipt,
} from '../infra/unloading-repository';
import { assertBranchInScope, invalid } from './errors';
import { loadOpenDraft } from './goods-receipt-load';
import type { PurchasingCommandOptions } from './options';

export function recordUnloadingCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<RecordUnloadingInput, UnloadingResult> {
  return {
    module: 'purchasing',
    name: 'record_unloading',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: recordUnloadingSchema,
    commandId: (input) => input.commandId,
    resultSchema: unloadingResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      await lockGoodsReceipt(tx, input.goodsReceiptId);
      const receipt = await loadOpenDraft(tx, input.goodsReceiptId, options.branchId);
      const before = deriveUnloading(await findUnloadingEvents(tx, receipt.id));
      if (!moveUnloading(before.state, input.action)) {
        throw invalid('action', purchasingCommandErrors.unloadingNotAllowed.message);
      }
      const eventId = await insertUnloadingEvent(tx, {
        goodsReceipt: receipt,
        action: input.action,
        reason: input.reason,
        by: { id: actor.id, name: actor.label },
        stamp,
      });
      const after = deriveUnloading(await findUnloadingEvents(tx, receipt.id));
      return {
        result: {
          commandId: input.commandId,
          goodsReceiptId: receipt.id,
          state: after.state,
          workedSeconds: after.workedSeconds,
        },
        auditedRows: [
          {
            entity: 'goods_receipt_unloading_event',
            entityId: eventId,
            action: 'insert',
            branchId: receipt.branchId,
            fields: [
              { field: 'action', after: input.action },
              { field: 'reason', after: input.reason },
            ],
          },
        ],
      };
    },
  };
}
