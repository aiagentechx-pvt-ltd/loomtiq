import { permissionKey } from '@loomtiq/auth';
import {
  openingBalanceCommandSchema,
  receiveResultSchema,
  type OpeningBalanceCommand,
  type ReceiveResult,
} from '@loomtiq/contracts';
import { type CommandDefinition } from '@loomtiq/write';
import { openingBalanceSave } from '../domain/permissions';
import { assertBranchInScope, inboundCommandOutcome } from './create-stock';
import type { InventoryPorts } from './ports';
import { postOpening } from './post-opening';

export interface OpeningBalanceFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** Posts an opening balance: stock arrives from the opening location into a physical place. */
export function openingBalanceCommand(
  factory: OpeningBalanceFactoryInput,
): CommandDefinition<OpeningBalanceCommand, ReceiveResult> {
  return {
    module: 'inventory',
    name: 'opening_balance',
    permission: { kind: 'catalogue', key: permissionKey(openingBalanceSave) },
    schema: openingBalanceCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: receiveResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const posted = await postOpening(session, factory);
      return inboundCommandOutcome({
        commandId: session.input.commandId,
        branchId: factory.branchId,
        movementType: 'opening_balance',
        posted,
      });
    },
  };
}
