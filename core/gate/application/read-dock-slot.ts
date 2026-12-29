import { dockSlotErrors, dockSlotSchema, type DockSlot } from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { z } from 'zod';
import { findDockDoors } from '../infra/dock-door-repository';
import { findDockSlot, findReceiptsOfSlots, type SlotRow } from '../infra/dock-slot-repository';
import type { GateReadCaller } from './read-gate-visit';
import { receiptRefOf } from './receipt-refs';
import { DOCK_SLOT_FIELD, GateRefusal } from './refusal';

/** The slot as a screen shows it, with its door and the numbers of its expected receipts. */
export function dockSlotOf(
  slot: SlotRow,
  shown: {
    dockDoor: DockSlot['dockDoor'] | undefined;
    expectedReceipts: DockSlot['expectedReceipts'];
  },
): DockSlot {
  return dockSlotSchema.parse({
    ...slot,
    ...shown,
    bookedBy: { id: slot.bookedById, name: slot.bookedByName },
    bookedAt: slot.createdAt.toISOString(),
  });
}

/** One slot of the active branch, whether it is booked, arrived or cancelled. */
export async function readDockSlot(
  caller: GateReadCaller,
  branchId: string,
  dockSlotId: string,
): Promise<DockSlot> {
  if (!z.uuid().safeParse(dockSlotId).success) {
    throw new GateRefusal(dockSlotErrors.dockSlotNotFound, DOCK_SLOT_FIELD, dockSlotId);
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const slot = await findDockSlot(tx, { branchId, dockSlotId });
    if (!slot) {
      throw new GateRefusal(dockSlotErrors.dockSlotNotFound, DOCK_SLOT_FIELD, dockSlotId);
    }
    const [dockDoor] = await findDockDoors(tx, { branchId, dockDoorId: slot.dockDoorId });
    const links = await findReceiptsOfSlots(tx, [dockSlotId]);
    const receiptIds = links.map((link) => link.expectedReceiptId);
    const receipts = await caller.ports.lookupExpectedReceipts(tx, receiptIds);
    const expectedReceipts = receiptIds.map((id) => receiptRefOf(receipts, id));
    return dockSlotOf(slot, { dockDoor, expectedReceipts });
  });
}
