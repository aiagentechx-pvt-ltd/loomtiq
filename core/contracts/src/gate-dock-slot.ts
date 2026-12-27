import { z } from 'zod';
import { version } from './purchasing-read';
import { count, date, id, namedRef, person } from './purchasing-refs';

export const dockSlotLimits = { expectedReceiptsPerSlotMax: 10 } as const;

export const dockSlotMessages = {
  plainTime: 'Enter a time as HH:MM on a 24-hour clock.',
  receiptRepeated: 'Each expected receipt can be named once per slot.',
  endAfterStart: 'The end must be after the start, on the same day.',
  minutesOnlyWhenLate: 'Only a late slot has late minutes.',
} as const;

export const dockSlotReadPaths = {
  slot: '/v1/gate/dock-slots/{dockSlotId}',
  schedule: '/v1/gate/dock-schedule',
} as const;

/** Arrived and cancelled slots are history: they never change again. */
export const dockSlotStatuses = ['booked', 'cancelled', 'arrived'] as const;

/** `HH:MM` on a 24-hour clock. The database checks the stored times with the same text. */
export const plainTimePattern = '^([01][0-9]|2[0-3]):[0-5][0-9]$';

/** A local time at the branch. A slot is a plan, so no instant is derived from it (rule 4). */
export const plainTime = z.string().regex(new RegExp(plainTimePattern), dockSlotMessages.plainTime);

const receiptRefs = z.array(z.object({ id, number: z.string() }));

export const dockSlotSchema = z.object({
  id,
  dockDoor: namedRef,
  slotDate: date,
  startTime: plainTime,
  endTime: plainTime,
  expectedReceipts: receiptRefs.min(1).max(dockSlotLimits.expectedReceiptsPerSlotMax),
  status: z.enum(dockSlotStatuses),
  version,
  bookedBy: person,
  bookedAt: z.iso.datetime(),
});

export const dockScheduleQuerySchema = z.object({ slotDate: date, dockDoorId: id.optional() });

const scheduledSlotSchema = z
  .object({
    slot: dockSlotSchema,
    /** The window has started and the vehicle was not let in. The server decides it at each read. */
    late: z.boolean(),
    /** Null when the slot is not late, or its date is before today. */
    lateMinutes: count.nullable(),
  })
  .refine((entry) => entry.late || entry.lateMinutes === null, {
    message: dockSlotMessages.minutesOnlyWhenLate,
    path: ['lateMinutes'],
  });

const vehicleOnScheduleSchema = z.object({
  gateVisitId: id,
  vehicleRef: z.string(),
  expectedReceipts: receiptRefs,
  assignedAt: z.iso.datetime(),
});

const doorScheduleSchema = z.object({
  dockDoor: namedRef,
  /** The vehicle on the door now, whatever date is asked. */
  vehicleOnDoor: vehicleOnScheduleSchema.nullable(),
  slots: z.array(scheduledSlotSchema),
});

/** Every active door of the branch, with its booked slots of one date. */
export const dockScheduleSchema = z.object({
  slotDate: date,
  /** When the server read the branch's clock. Null when the host gives none, and then no slot is late. */
  asOf: z.iso.datetime().nullable(),
  doors: z.array(doorScheduleSchema),
});

export const slotReceiptIds = z
  .array(id)
  .min(1)
  .max(dockSlotLimits.expectedReceiptsPerSlotMax)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: dockSlotMessages.receiptRepeated,
  });

export type DockSlotStatus = (typeof dockSlotStatuses)[number];
export type DockSlot = z.infer<typeof dockSlotSchema>;
export type DockScheduleQuery = z.infer<typeof dockScheduleQuerySchema>;
export type DockSchedule = z.infer<typeof dockScheduleSchema>;
