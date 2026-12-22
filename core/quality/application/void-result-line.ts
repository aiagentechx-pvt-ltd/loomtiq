import {
  captureErrors,
  captureResultSchema,
  voidResultLineSchema,
  type VoidResultLineInput,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { inspectionSave } from '../domain/permissions';
import { findLineOfUnit, insertVoid } from '../infra/result-line-repository';
import {
  auditedLine,
  CaptureRefusal,
  loadOpenUnit,
  notFound,
  type CaptureResult,
} from './capture-support';

export interface VoidResultLineFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
}

/** Voids one line of an open unit with a reason. The line stays; a void row names it (ADR-0026 D3). */
export function voidResultLineCommand(
  factory: VoidResultLineFactoryInput,
): CommandDefinition<VoidResultLineInput, CaptureResult> {
  return {
    module: 'quality',
    name: 'void_result_line',
    permission: { kind: 'catalogue', key: permissionKey(inspectionSave) },
    schema: voidResultLineSchema,
    commandId: (input) => input.commandId,
    resultSchema: captureResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, actor } = session;
      const unit = await loadOpenUnit(session, factory.branchId, input.inspectionUnitId);
      const line = await findLineOfUnit(tx, {
        unitId: unit.id,
        lineKind: input.lineKind,
        lineId: input.lineId,
      });
      if (!line) {
        throw notFound();
      }
      if (line.voided) {
        throw new CaptureRefusal(captureErrors.lineAlreadyVoided, 'lineId');
      }
      const voidId = uuidv7();
      await insertVoid(tx, stamp, {
        id: voidId,
        branchId: factory.branchId,
        lineKind: input.lineKind,
        lineId: input.lineId,
        reason: input.reason,
        voidedByName: actor.label,
      });
      return {
        result: { commandId: input.commandId, lineId: null },
        auditedRows: auditedLine('result_void', {
          id: voidId,
          branchId: factory.branchId,
          fields: [
            { field: 'line_kind', after: input.lineKind },
            { field: 'line_id', after: input.lineId },
            { field: 'reason', after: input.reason },
          ],
        }),
      };
    },
  };
}
