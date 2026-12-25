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
import { isOpen, releaseOpenReservations, type ReleasedReservation } from './release-reservations';

const REQUEST_OPEN_STATE = 'open';

export interface CancelMaterialRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
}

/** The version the client read is not the stored one. */
export function versionConflict(current: MaterialRequestRecord): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}

/** The request, locked: of the branch, still open, and at the version the caller read. */
export async function lockOpenRequestAt(
  tx: AppDatabase,
  read: { readonly requestId: string; readonly branchId: string; readonly version: number },
): Promise<MaterialRequestRecord> {
  const [request] = await lockMaterialRequests(tx, [read.requestId]);
  if (!request || request.branchId !== read.branchId) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (request.state !== REQUEST_OPEN_STATE) {
    refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.state);
  }
  if (request.version !== read.version) {
    throw versionConflict(request);
  }
  return request;
}

/** Lets go of every open reservation of the request's lines. */
export async function releaseHeldBy(
  tx: AppDatabase,
  held: { request: MaterialRequestRecord; reasonCode: string; stamp: WriteStamp },
): Promise<{ released: ReleasedReservation[]; auditedRows: AuditedRow[] }> {
  const { request, reasonCode, stamp } = held;
  const found = await findReleasableReservationsOfRequest(tx, request.id);
  return releaseOpenReservations(tx, {
    stamp,
    reasonCode,
    branchId: request.branchId,
    reservations: found.filter(isOpen),
    conflictField: 'materialRequestId',
  });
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
      const request = await lockOpenRequestAt(tx, {
        requestId: input.materialRequestId,
        branchId: factory.branchId,
        version: input.expectedVersion,
      });
      const { auditedRows: releasedRows } = await releaseHeldBy(tx, {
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
