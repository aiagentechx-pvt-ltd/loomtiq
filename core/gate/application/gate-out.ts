import { permissionKey } from '@loomtiq/auth';
import {
  gateCommandErrors,
  gateVisitResultSchema,
  recordGateOutSchema,
  type GateVisitResult,
  type RecordGateOutInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { gateVisitEdit } from '../domain/permissions';
import { findVisitById, recordVisitGateOut } from '../infra/gate-visit-repository';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';
import { GateRefusal } from './refusal';

const VISIT_FIELD = 'gateVisitId';

/** Says why no visit could be taken off the site: it is not in this branch, or it has left. */
async function refusalForVisitNotOnSite(
  tx: AppDatabase,
  branchId: string,
  gateVisitId: string,
): Promise<GateRefusal> {
  const visit = await findVisitById(tx, gateVisitId);
  const refusal =
    visit?.branchId === branchId
      ? gateCommandErrors.gateVisitAlreadyOut
      : gateCommandErrors.gateVisitNotFound;
  return new GateRefusal(refusal, VISIT_FIELD, gateVisitId);
}

export function recordGateOutCommand(
  options: Pick<GateCommandOptions, 'branchId'>,
): CommandDefinition<RecordGateOutInput, GateVisitResult> {
  return {
    module: 'gate',
    name: 'record_gate_out',
    permission: { kind: 'catalogue', key: permissionKey(gateVisitEdit) },
    schema: recordGateOutSchema,
    commandId: (input) => input.commandId,
    resultSchema: gateVisitResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      const left = await recordVisitGateOut(tx, {
        gateVisitId: input.gateVisitId,
        branchId: options.branchId,
        stamp,
      });
      if (!left) {
        throw await refusalForVisitNotOnSite(tx, options.branchId, input.gateVisitId);
      }
      return {
        result: {
          commandId: input.commandId,
          gateVisitId: input.gateVisitId,
          gateInAt: left.gateInAt.toISOString(),
          gateOutAt: stamp.at.toISOString(),
        },
        auditedRows: [
          {
            entity: 'gate_visit',
            entityId: input.gateVisitId,
            action: 'update',
            branchId: options.branchId,
            fields: [{ field: 'gate_out_at', before: null, after: stamp.at.toISOString() }],
          },
        ],
      };
    },
  };
}
