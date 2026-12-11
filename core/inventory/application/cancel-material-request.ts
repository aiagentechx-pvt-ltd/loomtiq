import {
  cancelMaterialRequestCommandSchema,
  cancelMaterialRequestResultSchema,
  materialRequestErrors,
  type CancelMaterialRequestCommand,
  type CancelMaterialRequestResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
} from '@loomtiq/write';
import { materialRequestCancel } from '../domain/permissions';
import {
  cancelMaterialRequestRow,
  findMaterialRequest,
  type MaterialRequestRecord,
} from '../infra/material-request-repository';
import { refuse, refuseWith } from './line-support';

const REQUEST_OPEN_STATE = 'open';

export interface CancelMaterialRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
}

/** The version the client read is not the stored one. */
function versionConflict(current: MaterialRequestRecord): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}

/** Cancels an open request with a reason; its lines stay for the record. */
export function cancelMaterialRequestCommand(
  factory: CancelMaterialRequestFactoryInput,
): CommandDefinition<CancelMaterialRequestCommand, CancelMaterialRequestResult> {
  return {
    module: 'inventory',
    name: 'cancel_material_request',
    permission: { kind: 'catalogue', key: permissionKey(materialRequestCancel) },
    schema: cancelMaterialRequestCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: cancelMaterialRequestResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const request = await findMaterialRequest(tx, input.materialRequestId);
      if (!request || request.branchId !== factory.branchId) {
        throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
      }
      if (request.state !== REQUEST_OPEN_STATE) {
        refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.state);
      }
      if (request.version !== input.expectedVersion) {
        throw versionConflict(request);
      }
      const written = await cancelMaterialRequestRow(tx, {
        current: request,
        reasonCode: input.reasonCode,
        stamp,
      });
      if (written === 'conflict') {
        throw versionConflict(request);
      }
      return {
        result: {
          commandId: input.commandId,
          materialRequestId: request.id,
          version: request.version + 1,
        },
        auditedRows: [
          {
            entity: 'material_request',
            entityId: request.id,
            action: 'update',
            branchId: request.branchId,
            fields: [
              { field: 'state', before: request.state, after: 'cancelled' },
              { field: 'cancel_reason_code', before: null, after: input.reasonCode },
            ],
          },
        ],
      };
    },
  };
}
