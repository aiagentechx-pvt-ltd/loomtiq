import { permissionKey } from '@loomtiq/auth';
import {
  cancelDockSlotSchema,
  dockSlotResultSchema,
  type CancelDockSlotInput,
  type DockSlotResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { gateDockSlotCancel } from '../domain/permissions';
import { endSlots } from '../infra/dock-slot-repository';
import { lockBookedSlot } from './dock-slot-checks';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';

/** Cancels a booked slot at the version read. Its expected receipts can be booked again. */
export function cancelDockSlotCommand(
  options: Pick<GateCommandOptions, 'branchId'>,
): CommandDefinition<CancelDockSlotInput, DockSlotResult> {
  const { branchId } = options;
  return {
    module: 'gate',
    name: 'cancel_dock_slot',
    permission: { kind: 'catalogue', key: permissionKey(gateDockSlotCancel) },
    schema: cancelDockSlotSchema,
    commandId: (input) => input.commandId,
    resultSchema: dockSlotResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      const { commandId, dockSlotId, expectedVersion } = input;
      assertBranchInScope(scope, branchId);
      const slot = await lockBookedSlot(tx, { branchId, dockSlotId, expectedVersion });
      await endSlots(tx, { dockSlotIds: [dockSlotId], ending: { status: 'cancelled' }, stamp });
      return {
        result: { commandId, dockSlotId, status: 'cancelled', version: slot.version + 1 },
        auditedRows: [
          {
            entity: 'gate_dock_slot',
            entityId: dockSlotId,
            action: 'update',
            branchId,
            fields: [{ field: 'status', before: slot.status, after: 'cancelled' }],
          },
        ],
      };
    },
  };
}
