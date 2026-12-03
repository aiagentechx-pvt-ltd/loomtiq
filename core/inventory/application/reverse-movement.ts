import { permissionKey } from '@loomtiq/auth';
import {
  movementResultSchema,
  reverseCommandSchema,
  type MovementResult,
  type ReverseCommand,
} from '@loomtiq/contracts';
import { type CommandDefinition } from '@loomtiq/write';
import { reversalSave } from '../domain/permissions';
import { assertBranchInScope } from './create-stock';
import type { InventoryPorts } from './ports';
import { postReversal } from './post-reversal';

export interface ReverseMovementFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** Corrects a posted movement by a mirror that nets it to zero (rule 7). */
export function reverseMovementCommand(
  factory: ReverseMovementFactoryInput,
): CommandDefinition<ReverseCommand, MovementResult> {
  return {
    module: 'inventory',
    name: 'reversal',
    permission: { kind: 'catalogue', key: permissionKey(reversalSave) },
    schema: reverseCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: movementResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const posted = await postReversal(session, factory);
      return {
        result: posted,
        auditedRows: [
          {
            entity: 'movement',
            entityId: posted.movementId,
            action: 'insert',
            branchId: factory.branchId,
            fields: [
              { field: 'movement_type', after: 'reversal' },
              { field: 'reversal_of', after: session.input.movementId },
              { field: 'line_count', after: posted.lineIds.length },
            ],
          },
        ],
      };
    },
  };
}
