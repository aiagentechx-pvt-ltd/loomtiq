import { z } from 'zod';
import { commandEnvelope, commandId, positiveQuantity } from './inventory-commands';
import { gateStopNote } from './gate-stop';
import {
  driverName,
  gateLimits,
  gateMessages,
  gateVisitDetailsSchema,
  vehicleRef,
} from './gate-visit';
import { id } from './purchasing-refs';

const positiveWeight = positiveQuantity.nullable().default(null);

/** The details a guard sends: a weight, when given, is above zero. */
export const gateVisitDetailsInputSchema = gateVisitDetailsSchema.extend({
  grossWeight: positiveWeight,
  invoiceGrossWeight: positiveWeight,
});

/** The server stamps both instants (ADR-0025 D2), so no command carries one. A visit changes once, so the visit state is the guard, not a version. */
export const recordGateInSchema = z
  .object({
    ...commandEnvelope,
    vehicleRef,
    driverName,
    expectedReceiptIds: z
      .array(id)
      .min(1)
      .max(gateLimits.expectedReceiptsPerVisitMax)
      .refine((ids) => new Set(ids).size === ids.length, { message: gateMessages.receiptRepeated }),
    details: gateVisitDetailsInputSchema.prefault({}),
    /** The held stop this gate-in lets in. No default, so a retry sent before the field keeps its fingerprint (rule 11). */
    gateStopId: id.optional(),
    letInNote: gateStopNote.optional(),
    /** The door given at gate-in. Without one the vehicle waits for a door. */
    dockDoorId: id.optional(),
  })
  .refine(({ gateStopId, letInNote }) => letInNote === undefined || gateStopId !== undefined, {
    message: gateMessages.noteNeedsStop,
    path: ['letInNote'],
  });

export const recordGateOutSchema = z.object({ ...commandEnvelope, gateVisitId: id });

export const gateVisitResultSchema = z.object({
  commandId,
  gateVisitId: id,
  gateInAt: z.iso.datetime(),
  gateOutAt: z.iso.datetime().nullable(),
});

/** The codes these commands add to the write envelope. */
export const gateCommandErrors = {
  expectedReceiptNotFound: {
    code: 'expected_receipt_not_found',
    message: 'The expected receipt was not found in this branch.',
  },
  expectedReceiptNotSubmitted: {
    code: 'expected_receipt_not_submitted',
    message: 'The expected receipt is not submitted yet.',
  },
  expectedReceiptOnSite: {
    code: 'expected_receipt_on_site',
    message: 'The expected receipt is already on a vehicle that is on site.',
  },
  gateVisitNotFound: {
    code: 'gate_visit_not_found',
    message: 'The gate visit was not found.',
  },
  gateVisitAlreadyOut: {
    code: 'gate_visit_already_out',
    message: 'The vehicle has already left.',
  },
} as const;

export type RecordGateInInput = z.infer<typeof recordGateInSchema>;
export type RecordGateOutInput = z.infer<typeof recordGateOutSchema>;
export type GateVisitResult = z.infer<typeof gateVisitResultSchema>;
