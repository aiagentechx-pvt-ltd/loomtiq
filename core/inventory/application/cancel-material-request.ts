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
  DOCUMENT_NOT_ALLOWED,
  PRODUCTION_ORDER_DOCUMENT_TYPE,
} from '../domain/reserved-document-type';
import {
  cancelMaterialRequestRow,
  lockRequestOfBranch,
  type MaterialRequestRecord,
} from '../infra/material-request-repository';
import { findReleasableReservationsOfRequest } from '../infra/reservation-repository';
import { notFound } from './issue-against-request';
import { refuse, refuseWith } from './line-support';
import { isOpen, releaseOpenReservations, type ReleasedReservation } from './release-reservations';

const REQUEST_OPEN_STATE = 'open';

export interface CancelMaterialRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  /**
   * Set by the module that owns the document the request serves, in a nested command. A route leaves
   * it out, so nobody cancels a production order's request around the order.
   */
  readonly ownDocumentType?: string;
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

async function lockRequest(
  tx: AppDatabase,
  wanted: { readonly materialRequestId: string; readonly branchId: string },
): Promise<MaterialRequestRecord> {
  const request = await lockRequestOfBranch(tx, wanted);
  if (request === null) {
    throw notFound();
  }
  return request;
}

function assertOpenAt(request: MaterialRequestRecord, version: number): void {
  if (request.state !== REQUEST_OPEN_STATE) {
    refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.state);
  }
  if (request.version !== version) {
    throw versionConflict(request);
  }
}

/** The request, locked: of the branch, still open, and at the version the caller read. */
export async function lockOpenRequestAt(
  tx: AppDatabase,
  read: { readonly materialRequestId: string; readonly branchId: string; readonly version: number },
): Promise<MaterialRequestRecord> {
  const request = await lockRequest(tx, read);
  assertOpenAt(request, read.version);
  return request;
}

/** Only the module that owns production orders cancels the request of one (ADR-0039 D4). */
function assertMayCancel(
  request: MaterialRequestRecord,
  ownDocumentType: string | undefined,
): void {
  const type = request.forDocumentType;
  if (type === PRODUCTION_ORDER_DOCUMENT_TYPE && type !== ownDocumentType) {
    refuse('materialRequestId', DOCUMENT_NOT_ALLOWED, type);
  }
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
      const request = await lockRequest(tx, {
        materialRequestId: input.materialRequestId,
        branchId: factory.branchId,
      });
      // Before the state and the version: reading the request again would not help this caller.
      assertMayCancel(request, factory.ownDocumentType);
      assertOpenAt(request, input.expectedVersion);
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
