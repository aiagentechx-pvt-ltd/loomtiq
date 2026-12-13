import {
  cancelMaterialRequestCommandSchema,
  cancelMaterialRequestResultSchema,
  materialRequestErrors,
  type CancelMaterialRequestCommand,
  type CancelMaterialRequestResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
} from '@loomtiq/write';
import { materialRequestCancel } from '../domain/permissions';
import {
  cancelMaterialRequestRow,
  lockMaterialRequests,
  type MaterialRequestRecord,
} from '../infra/material-request-repository';
import { findReleasableReservationsOfRequest } from '../infra/reservation-repository';
import { refuse, refuseWith } from './line-support';
import { isOpen, releaseOpenReservations } from './release-reservations';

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

/** Lets go of every open reservation of the request's lines; returns the audited rows. */
async function releaseHeldBy(
  tx: AppDatabase,
  held: { request: MaterialRequestRecord; reasonCode: string; stamp: WriteStamp },
): Promise<AuditedRow[]> {
  const { request, reasonCode, stamp } = held;
  const found = await findReleasableReservationsOfRequest(tx, request.id);
  const { auditedRows } = await releaseOpenReservations(tx, {
    stamp,
    reasonCode,
    branchId: request.branchId,
    reservations: found.filter(isOpen),
    conflictField: 'materialRequestId',
  });
  return auditedRows;
}

function cancelledRowOf(request: MaterialRequestRecord, reasonCode: string): AuditedRow {
  return {
    entity: 'material_request',
    entityId: request.id,
    action: 'update',
    branchId: request.branchId,
    fields: [
      { field: 'state', before: request.state, after: 'cancelled' },
      { field: 'cancel_reason_code', before: null, after: reasonCode },
    ],
  };
}

/** Cancels an open request with a reason and lets go of what it still holds; its lines stay for the record. */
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
      const [request] = await lockMaterialRequests(tx, [input.materialRequestId]);
      if (!request || request.branchId !== factory.branchId) {
        throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
      }
      if (request.state !== REQUEST_OPEN_STATE) {
        refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.state);
      }
      if (request.version !== input.expectedVersion) {
        throw versionConflict(request);
      }
      const releasedRows = await releaseHeldBy(tx, {
        request,
        reasonCode: input.reasonCode,
        stamp,
      });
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
        auditedRows: [...releasedRows, cancelledRowOf(request, input.reasonCode)],
      };
    },
  };
}
