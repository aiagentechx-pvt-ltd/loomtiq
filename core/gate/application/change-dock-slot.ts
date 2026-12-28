import { permissionKey } from '@loomtiq/auth';
import {
  changeDockSlotSchema,
  dockSlotErrors,
  dockSlotResultSchema,
  type ChangeDockSlotInput,
  type DockSlotResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition, CommandSession } from '@loomtiq/write';
import { gateDockSlotEdit } from '../domain/permissions';
import { lockDockDoors, type DockDoorRow } from '../infra/dock-door-repository';
import {
  closeSlotReceipts,
  findDockSlot,
  findReceiptsOfSlots,
  openSlotReceipts,
  updateSlotWindow,
  type SlotRow,
  type SlotTarget,
} from '../infra/dock-slot-repository';
import {
  assertWindowFree,
  lockBookedSlot,
  saveOrRefuseSlottedReceipt,
  slotAuditRow,
} from './dock-slot-checks';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';
import { DOCK_SLOT_FIELD, GateRefusal } from './refusal';
import { assertReceiptsOutsideGate } from './receipts-outside-gate';
import { requireActiveDoor } from './vehicle-door';

interface LockedSlot {
  slot: SlotRow;
  oldDoor: DockDoorRow;
  newDoor: DockDoorRow;
}

/**
 * Holds the door the slot is on, the door it goes to, and then the slot. A slot that moved to a third
 * door after the first read has another version, so it is refused.
 */
async function lockSlotAndDoors(
  tx: AppDatabase,
  target: SlotTarget & { expectedVersion: number; newDoorId: string },
): Promise<LockedSlot> {
  const planned = await findDockSlot(tx, target);
  if (!planned) {
    throw new GateRefusal(dockSlotErrors.dockSlotNotFound, DOCK_SLOT_FIELD, target.dockSlotId);
  }
  const doors = await lockDockDoors(tx, {
    branchId: target.branchId,
    dockDoorIds: [planned.dockDoorId, target.newDoorId],
  });
  const slot = await lockBookedSlot(tx, target);
  const doorOf = (dockDoorId: string) =>
    requireActiveDoor(
      doors.find((door) => door.id === dockDoorId),
      dockDoorId,
    );
  // A door with a booked slot cannot be switched off, so the old one is active too.
  return { slot, oldDoor: doorOf(slot.dockDoorId), newDoor: doorOf(target.newDoorId) };
}

/** Makes the slot booked for exactly the receipts of the input. Returns the ones it was booked for. */
async function replaceReceipts(
  { tx, input, stamp }: CommandSession<ChangeDockSlotInput>,
  options: GateCommandOptions,
): Promise<string[]> {
  const { dockSlotId, expectedReceiptIds } = input;
  const links = await findReceiptsOfSlots(tx, [dockSlotId]);
  const oldIds = links.map((link) => link.expectedReceiptId);
  const removedIds = oldIds.filter((id) => !expectedReceiptIds.includes(id));
  const addedIds = expectedReceiptIds.filter((id) => !oldIds.includes(id));
  if (removedIds.length > 0) {
    await closeSlotReceipts(tx, { dockSlotId, expectedReceiptIds: removedIds, stamp });
  }
  if (addedIds.length > 0) {
    const { branchId } = options;
    await saveOrRefuseSlottedReceipt(addedIds, () =>
      openSlotReceipts(tx, { branchId, dockSlotId, expectedReceiptIds: addedIds, stamp }),
    );
    // Last, so a gate-in of one of them that this change waited for is seen.
    await assertReceiptsOutsideGate(options, tx, addedIds);
  }
  return oldIds;
}

/** Moves a booked slot to another window or door, or books it for other receipts, at the version read. */
export function changeDockSlotCommand(
  options: GateCommandOptions,
): CommandDefinition<ChangeDockSlotInput, DockSlotResult> {
  const { branchId } = options;
  return {
    module: 'gate',
    name: 'change_dock_slot',
    permission: { kind: 'catalogue', key: permissionKey(gateDockSlotEdit) },
    schema: changeDockSlotSchema,
    commandId: (input) => input.commandId,
    resultSchema: dockSlotResultSchema,
    handle: async (session) => {
      const { tx, input, scope, stamp } = session;
      const { commandId, dockSlotId, expectedVersion, dockDoorId, expectedReceiptIds } = input;
      const { slotDate, startTime, endTime } = input;
      assertBranchInScope(scope, branchId);
      const target = { branchId, dockSlotId };
      const { slot, oldDoor, newDoor } = await lockSlotAndDoors(tx, {
        ...target,
        expectedVersion,
        newDoorId: dockDoorId,
      });
      const window = { dockDoorId, slotDate, startTime, endTime };
      await assertWindowFree(options, tx, { window, exceptSlotId: dockSlotId });
      const version = slot.version + 1;
      await updateSlotWindow(tx, { dockSlotId, window, stamp: { ...stamp, version } });
      const oldReceiptIds = await replaceReceipts(session, options);
      return {
        result: { commandId, dockSlotId, status: slot.status, version },
        auditedRows: [
          slotAuditRow(
            target,
            { doorCode: newDoor.code, window, expectedReceiptIds },
            { doorCode: oldDoor.code, window: slot, expectedReceiptIds: oldReceiptIds },
          ),
        ],
      };
    },
  };
}
