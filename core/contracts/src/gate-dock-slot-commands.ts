import { z } from 'zod';
import { dockSlotMessages, dockSlotStatuses, plainTime, slotReceiptIds } from './gate-dock-slot';
import { commandEnvelope, commandId } from './inventory-commands';
import { version } from './purchasing-read';
import { date, id } from './purchasing-refs';

const slotFields = {
  ...commandEnvelope,
  dockDoorId: id,
  slotDate: date,
  startTime: plainTime,
  endTime: plainTime,
  expectedReceiptIds: slotReceiptIds,
};

/** Two `HH:MM` texts sort as their times do. */
const endsAfterStart = (slot: { startTime: string; endTime: string }) =>
  slot.endTime > slot.startTime;
const endAfterStart = { message: dockSlotMessages.endAfterStart, path: ['endTime'] };

export const bookDockSlotSchema = z.object(slotFields).refine(endsAfterStart, endAfterStart);

/** Changes a booked slot in place, at the version read. */
export const changeDockSlotSchema = z
  .object({ ...slotFields, dockSlotId: id, expectedVersion: version })
  .refine(endsAfterStart, endAfterStart);

export const cancelDockSlotSchema = z.object({
  ...commandEnvelope,
  dockSlotId: id,
  expectedVersion: version,
});

export const dockSlotResultSchema = z.object({
  commandId,
  dockSlotId: id,
  status: z.enum(dockSlotStatuses),
  version,
});

/** The codes the slot commands add to the write envelope. */
export const dockSlotErrors = {
  dockSlotNotFound: {
    code: 'dock_slot_not_found',
    message: 'The booked slot was not found in this branch.',
  },
  dockSlotNotOpen: {
    code: 'dock_slot_not_open',
    message: 'The slot can no longer change: its vehicle arrived or it was cancelled.',
  },
  dockSlotOverlap: {
    code: 'dock_slot_overlap',
    message: 'Another slot is booked on this door in that time.',
  },
  expectedReceiptHasOpenSlot: {
    code: 'expected_receipt_has_open_slot',
    message: 'The expected receipt already has a booked slot.',
  },
} as const;

export type BookDockSlotInput = z.infer<typeof bookDockSlotSchema>;
export type ChangeDockSlotInput = z.infer<typeof changeDockSlotSchema>;
export type CancelDockSlotInput = z.infer<typeof cancelDockSlotSchema>;
export type DockSlotResult = z.infer<typeof dockSlotResultSchema>;
