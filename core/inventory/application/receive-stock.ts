import { permissionKey } from '@loomtiq/auth';
import {
  receiveCommandSchema,
  receiveResultSchema,
  type ReceiveCommand,
  type ReceiveResult,
} from '@loomtiq/contracts';
import { type CommandDefinition } from '@loomtiq/write';
import { receiptSave } from '../domain/permissions';
import { assertBranchInScope, inboundCommandOutcome } from './create-stock';
import type { InventoryPorts } from './ports';
import { postReceipt } from './post-receipt';

export interface ReceiveStockFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** Posts a receipt: stock arrives from the supplier location into a physical location. */
export function receiveStockCommand(
  factory: ReceiveStockFactoryInput,
): CommandDefinition<ReceiveCommand, ReceiveResult> {
  return {
    module: 'inventory',
    name: 'receive_stock',
    permission: { kind: 'catalogue', key: permissionKey(receiptSave) },
    schema: receiveCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: receiveResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const posted = await postReceipt(session, factory);
      return inboundCommandOutcome({
        commandId: session.input.commandId,
        branchId: factory.branchId,
        movementType: 'receipt',
        posted,
        auditFields: [
          { field: 'source_document_code', after: session.input.sourceDocument?.code ?? null },
        ],
      });
    },
  };
}
