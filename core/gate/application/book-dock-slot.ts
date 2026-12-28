import { permissionKey } from '@loomtiq/auth';
import {
  bookDockSlotSchema,
  dockSlotResultSchema,
  type BookDockSlotInput,
  type DockSlotResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { gateDockSlotSave } from '../domain/permissions';
import { insertDockSlot } from '../infra/dock-slot-repository';
import { assertWindowFree, saveOrRefuseSlottedReceipt, slotAuditRow } from './dock-slot-checks';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';
import { assertReceiptsOutsideGate } from './receipts-outside-gate';
import { lockActiveDoor } from './vehicle-door';

/**
 * Books a door and a time window for the delivery one vehicle brings. The door's lock comes before
 * the look for an overlap, so two bookings of one window cannot both find it free.
 */
export function bookDockSlotCommand(
  options: GateCommandOptions,
): CommandDefinition<BookDockSlotInput, DockSlotResult> {
  const { branchId } = options;
  return {
    module: 'gate',
    name: 'book_dock_slot',
    permission: { kind: 'catalogue', key: permissionKey(gateDockSlotSave) },
    schema: bookDockSlotSchema,
    commandId: (input) => input.commandId,
    resultSchema: dockSlotResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      const { commandId, dockDoorId, slotDate, startTime, endTime, expectedReceiptIds } = input;
      assertBranchInScope(scope, branchId);
      const door = await lockActiveDoor(tx, { branchId, dockDoorId });
      const window = { dockDoorId, slotDate, startTime, endTime };
      await assertWindowFree(tx, { branchId, window });
      const bookedBy = { id: actor.id, name: actor.label };
      const dockSlotId = await saveOrRefuseSlottedReceipt(expectedReceiptIds, () =>
        insertDockSlot(tx, { branchId, window, expectedReceiptIds, bookedBy, stamp }),
      );
      // Last, so a gate-in of one of the receipts that this booking waited for is seen.
      await assertReceiptsOutsideGate(options, tx, expectedReceiptIds);
      return {
        result: { commandId, dockSlotId, status: 'booked', version: 1 },
        auditedRows: [
          slotAuditRow(
            { branchId, dockSlotId },
            { doorCode: door.code, window, expectedReceiptIds },
          ),
        ],
      };
    },
  };
}
