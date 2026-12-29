import { dockSlotErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { isUniqueViolationOn } from '@loomtiq/write';
import { findBookedSlotsOverlapping, type SlotWindow } from '../infra/dock-slot-repository';
import { OPEN_SLOT_FOR_RECEIPT_INDEX } from '../infra/schema';
import { EXPECTED_RECEIPT_FIELD, GateRefusal } from './refusal';

/** Refuses a window that another booked slot of the door overlaps. The caller holds the door's lock. */
export async function assertWindowFree(
  tx: AppDatabase,
  wanted: { branchId: string; window: SlotWindow },
): Promise<void> {
  const [other] = await findBookedSlotsOverlapping(tx, wanted);
  if (other) {
    throw new GateRefusal(
      dockSlotErrors.dockSlotOverlap,
      'startTime',
      `${other.startTime} to ${other.endTime}`,
    );
  }
}

/** Two people can book one expected receipt at once, so the open-slot index decides which slot it is in. */
export async function saveOrRefuseSlottedReceipt<T>(
  expectedReceiptIds: readonly string[],
  save: () => Promise<T>,
): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (isUniqueViolationOn(error, OPEN_SLOT_FOR_RECEIPT_INDEX)) {
      throw new GateRefusal(
        dockSlotErrors.expectedReceiptHasOpenSlot,
        EXPECTED_RECEIPT_FIELD,
        expectedReceiptIds.join(', '),
      );
    }
    throw error;
  }
}
