import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import {
  endSlots,
  findOpenSlotLinks,
  lockBookedSlotsOfReceipts,
} from '../infra/dock-slot-repository';

/**
 * Ends the booked slots of the receipts a vehicle brings: the slot was the plan for this vehicle.
 * Every receipt of such a slot can be booked again, also one the vehicle did not bring.
 */
export async function arriveDockSlots(
  tx: AppDatabase,
  arrival: { gateVisitId: string; expectedReceiptIds: readonly string[]; stamp: WriteStamp },
): Promise<AuditedRow[]> {
  const { gateVisitId, expectedReceiptIds, stamp } = arrival;
  const lockedSlots = await lockBookedSlotsOfReceipts(tx, expectedReceiptIds);
  if (lockedSlots.length === 0) {
    return [];
  }
  // A change that held the lock first may have taken the receipt out, so the links are read again.
  const links = await findOpenSlotLinks(tx, expectedReceiptIds);
  const arrivedSlots = lockedSlots.filter((slot) =>
    links.some((link) => link.gateDockSlotId === slot.id),
  );
  if (arrivedSlots.length === 0) {
    return [];
  }
  await endSlots(tx, {
    dockSlotIds: arrivedSlots.map((slot) => slot.id),
    ending: { status: 'arrived', arrivedVisitId: gateVisitId },
    stamp,
  });
  return arrivedSlots.map((slot) => ({
    entity: 'gate_dock_slot',
    entityId: slot.id,
    action: 'update',
    branchId: slot.branchId,
    fields: [
      { field: 'status', before: slot.status, after: 'arrived' },
      { field: 'arrived_visit_id', before: null, after: gateVisitId },
    ],
  }));
}
