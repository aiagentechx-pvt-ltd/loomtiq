import { permissionKey } from '@loomtiq/auth';
import {
  cancelDispatchResultSchema,
  cancelDispatchSchema,
  type CancelDispatchInput,
  type CancelDispatchResult,
} from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
} from '@loomtiq/write';
import { dispatchSave } from '../domain/permissions';
import { markDispatchCancelled } from '../infra/dispatch-repository';
import { assertBranchInScope, type CreateDispatchOptions } from './create-dispatch';
import { lockReadyDispatch } from './refusal';

/** The dispatch is no longer the version the clerk read. */
function versionConflict(current: { version: number; updatedBy: string; updatedAt: Date }) {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}

/**
 * Cancels a ready dispatch with a reason. Creating a dispatch holds no stock, so nothing is released:
 * the dispatch stops counting as taken once its status changes. The lines, the number and the pass
 * number stay as they were. It locks the row the gate-out locks, so only one of the two wins.
 */
export function cancelDispatchCommand(
  options: Pick<CreateDispatchOptions, 'branchId'>,
): CommandDefinition<CancelDispatchInput, CancelDispatchResult> {
  const { branchId } = options;
  return {
    module: 'shipping',
    name: 'cancel_dispatch',
    permission: { kind: 'catalogue', key: permissionKey(dispatchSave) },
    schema: cancelDispatchSchema,
    commandId: (input) => input.commandId,
    resultSchema: cancelDispatchResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, branchId);
      const { dispatchId, expectedVersion, reason, commandId } = input;
      const locked = await lockReadyDispatch(tx, { dispatchId, branchId });
      if (locked.version !== expectedVersion) {
        throw versionConflict(locked);
      }
      if (!(await markDispatchCancelled(tx, { dispatchId, expectedVersion, stamp }))) {
        throw versionConflict(locked);
      }
      return {
        result: { commandId, dispatchId, version: expectedVersion + 1 },
        auditedRows: [
          {
            entity: 'dispatch',
            entityId: dispatchId,
            action: 'update',
            branchId,
            fields: [
              { field: 'status', before: 'ready', after: 'cancelled' },
              { field: 'cancel_reason', before: null, after: reason },
            ],
          },
        ],
      };
    },
  };
}
