import {
  closeMaterialRequestCommandSchema,
  closeMaterialRequestResultSchema,
  type CloseMaterialRequestCommand,
  type CloseMaterialRequestResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import type { CommandDefinition } from '@loomtiq/write';
import { materialRequestCancel } from '../domain/permissions';
import { closeMaterialRequestRow } from '../infra/material-request-repository';
import { lockOpenRequestAt, releaseHeldBy, versionConflict } from './cancel-material-request';
import { assertBranchInScope } from './create-stock';
import { REQUEST_CLOSED_STATE, requestRowOf } from './issue-against-request';

/** Why the holds of a request closed as done are let go. */
const REQUEST_CLOSED_REASON = 'request_closed';

export interface CloseMaterialRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
}

/**
 * Closes an open request as done, whatever is still open on its lines, and lets go of what it still
 * holds (ADR-0039 D4). For the module that owns the document the request serves, as a nested command;
 * a route would let anyone close that document's request around its checks. It posts no movement.
 * The caller needs the cancel permission too, because this ends a request with open quantity.
 */
export function closeMaterialRequestCommand(
  factory: CloseMaterialRequestFactoryInput,
): CommandDefinition<CloseMaterialRequestCommand, CloseMaterialRequestResult> {
  return {
    module: 'inventory',
    name: 'close_material_request',
    permission: { kind: 'catalogue', key: permissionKey(materialRequestCancel) },
    schema: closeMaterialRequestCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: closeMaterialRequestResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, factory.branchId);
      const request = await lockOpenRequestAt(tx, {
        materialRequestId: input.materialRequestId,
        branchId: factory.branchId,
        version: input.version,
      });
      const { released, auditedRows } = await releaseHeldBy(tx, {
        request,
        reasonCode: REQUEST_CLOSED_REASON,
        stamp,
      });
      const written = await closeMaterialRequestRow(tx, { current: request, stamp });
      if (written === 'conflict') {
        throw versionConflict(request);
      }
      return {
        result: {
          commandId: input.commandId,
          materialRequestId: request.id,
          state: REQUEST_CLOSED_STATE,
          releasedReservationIds: released.map(({ reservation }) => reservation.id),
        },
        auditedRows: [...auditedRows, requestRowOf(request, REQUEST_CLOSED_STATE)],
      };
    },
  };
}
