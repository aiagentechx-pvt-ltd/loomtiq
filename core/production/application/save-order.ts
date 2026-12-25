import { permissionKey } from '@loomtiq/auth';
import {
  saveProductionOrderCommandSchema,
  saveProductionOrderResultSchema,
  type SaveProductionOrderCommand,
  type SaveProductionOrderResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { orderSave } from '../domain/permissions';
import { insertDraftOrder, overwriteDraftOrder } from '../infra/order-repository';
import { auditedInsertOrDelete, auditedUpdate } from './audited-row';
import { auditedOutputs, orderValues } from './order-audit';
import { checkedOrderOf } from './order-content';
import type { ProductionPorts } from './ports';
import { takeDraftOrder } from './take-draft-order';

const ORDER = 'production_order';

interface SaveOrderOptions {
  /** The active branch of the person: an order belongs to it. */
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

/** Saves an order as a draft: a new one, or a draft written over. It has no number until its release. */
export function saveOrderCommand(
  options: SaveOrderOptions,
): CommandDefinition<SaveProductionOrderCommand, SaveProductionOrderResult> {
  const { branchId } = options;
  return {
    module: 'production',
    name: 'save_production_order',
    permission: { kind: 'catalogue', key: permissionKey(orderSave) },
    schema: saveProductionOrderCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: saveProductionOrderResultSchema,
    handle: async ({ tx, input, actor, stamp }) => {
      const { commandId } = input;
      const current = input.draft && (await takeDraftOrder(tx, branchId, input.draft));
      const { content, packedOutputs } = await checkedOrderOf(tx, input, options);
      const id = current?.id ?? uuidv7();
      const draft = { id, branchId, content, packedOutputs, stamp };
      const record = { entity: ORDER, entityId: id, branchId };
      if (current === null) {
        const written = await insertDraftOrder(tx, { ...draft, createdByName: actor.label });
        const values = { status: 'draft', ...orderValues(content) };
        return {
          result: { commandId, orderId: id, version: 1 },
          auditedRows: [
            auditedInsertOrDelete({ ...record, action: 'insert' }, values),
            ...auditedOutputs(written, 'insert'),
          ],
        };
      }
      const replaced = await overwriteDraftOrder(tx, { ...draft, readVersion: current.version });
      // `takeDraftOrder` holds the lock, so this is only for a caller that skipped it.
      if (replaced === 'refused') {
        throw new Error(`Order ${id} changed while this command held it.`);
      }
      return {
        result: { commandId, orderId: id, version: current.version + 1 },
        auditedRows: [
          auditedUpdate(record, orderValues(current), orderValues(content)),
          ...auditedOutputs(replaced.dropped, 'delete'),
          ...auditedOutputs(replaced.written, 'insert'),
        ],
      };
    },
  };
}
