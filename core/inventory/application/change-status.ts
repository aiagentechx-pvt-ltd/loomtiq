import { permissionKey } from '@loomtiq/auth';
import {
  changeStatusCommandSchema,
  movementResultSchema,
  type ChangeStatusCommand,
  type MovementResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { statusChangeSave } from '../domain/permissions';
import { refuse } from './line-support';
import type { InventoryPorts } from './ports';
import { postStatusChange } from './post-status-change';

export interface ChangeStatusFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
  /** Set only by a host port that sends stored quantities; never from a body. */
  readonly quantitiesAlreadyChecked?: true;
  /**
   * Set only by the host port that runs quality's decision nested: the decision is being written in
   * the same transaction, so its release cannot be read back yet. Never from a body.
   */
  readonly releaseAlreadyDecided?: true;
}

/** Moves stock between statuses in place. Stock leaves "awaiting_qc" only with a disposition id that quality confirms releases it. */
export function changeStatusCommand(
  factory: ChangeStatusFactoryInput,
): CommandDefinition<ChangeStatusCommand, MovementResult> {
  return {
    module: 'inventory',
    name: 'change_status',
    permission: { kind: 'catalogue', key: permissionKey(statusChangeSave) },
    schema: changeStatusCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: movementResultSchema,
    handle: async (session) => {
      if (!session.scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const result = await postStatusChange(session, factory);
      return {
        result,
        auditedRows: [
          {
            entity: 'movement',
            entityId: result.movementId,
            action: 'insert',
            branchId: factory.branchId,
            fields: [
              { field: 'movement_type', after: 'status_change' },
              { field: 'line_count', after: result.lineIds.length },
              { field: 'reason_code', after: session.input.reasonCode },
            ],
          },
        ],
      };
    },
  };
}
