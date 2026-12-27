import { z } from 'zod';
import { driverName, shortText, vehicleRef } from './gate-visit';
import { pageSize, pageToken } from './inventory-read';
import { count, id, person } from './purchasing-refs';

export const gateStopLimits = {
  expectedReceiptsPerStopMax: 10,
  photosPerStopMax: 10,
  noteLength: 500,
  reasonCodeLength: 40,
} as const;

export const gateStopMessages = {
  reasonCode: 'A reason code uses lower-case letters, digits and underscores, up to 40 characters.',
  receiptRepeated: 'Each expected receipt can be named once per stop.',
  photoRepeated: 'Each photo can be attached once per stop.',
  heldHasNoDecision: 'A held vehicle has no decision, and a decided one has.',
} as const;

export const gateStopReadPaths = {
  stops: '/v1/gate/stops',
  stop: '/v1/gate/stops/{gateStopId}',
  reasons: '/v1/gate/stop-reasons',
} as const;

/** A stop is held until somebody lets the vehicle in or turns it away. It changes once. */
export const gateStopStatuses = ['held', 'let_in', 'turned_away'] as const;

/** A code of the pack's stop reasons. Core knows none of them (rule 8). */
export const gateStopReasonCode = z
  .string()
  .regex(
    new RegExp(`^[a-z0-9_]{1,${gateStopLimits.reasonCodeLength}}$`),
    gateStopMessages.reasonCode,
  );

export const gateStopNote = shortText(gateStopLimits.noteLength);

/** The expected receipts of a stop. A vehicle nobody expects names none. */
export const stoppedReceiptIds = z
  .array(id)
  .max(gateStopLimits.expectedReceiptsPerStopMax)
  .refine((ids) => new Set(ids).size === ids.length, { message: gateStopMessages.receiptRepeated });

export const stopPhotoIds = z
  .array(id)
  .max(gateStopLimits.photosPerStopMax)
  .refine((ids) => new Set(ids).size === ids.length, { message: gateStopMessages.photoRepeated });

const decisionSchema = z.object({
  decidedBy: person,
  decidedAt: z.iso.datetime(),
  /** Why the vehicle was turned away. Null for one that was let in. */
  reasonCode: gateStopReasonCode.nullable(),
  note: z.string().nullable(),
});

export const gateStopSchema = z
  .object({
    id,
    status: z.enum(gateStopStatuses),
    vehicleRef,
    driverName,
    /** The number is null for a receipt the caller cannot see. */
    expectedReceipts: z
      .array(z.object({ id, number: z.string().nullable() }))
      .max(gateStopLimits.expectedReceiptsPerStopMax),
    reasonCode: gateStopReasonCode,
    note: z.string().nullable(),
    photoFileIds: z.array(id).max(gateStopLimits.photosPerStopMax),
    stoppedBy: person,
    /** UTC instants set by the server (rule 4). */
    stoppedAt: z.iso.datetime(),
    decision: decisionSchema.nullable(),
    /** Whole seconds from the stop to its decision, or to `asOf` while it is held. A screen never counts them. */
    heldSeconds: count,
    asOf: z.iso.datetime(),
  })
  .refine((stop) => (stop.status === 'held') === (stop.decision === null), {
    message: gateStopMessages.heldHasNoDecision,
    path: ['decision'],
  });

export const gateStopReasonSchema = z.object({
  code: gateStopReasonCode,
  label: z.string(),
  noteRequired: z.boolean(),
});

export const gateStopsQuerySchema = z.object({
  pageSize,
  pageToken: pageToken.optional(),
  status: z.enum(gateStopStatuses).default('held'),
});

export const gateStopsSchema = z.object({
  rows: z.array(gateStopSchema),
  nextPageToken: z.string().nullable(),
  /** Every stop of the asked status, not only this page. */
  total: count,
});

export type GateStopStatus = (typeof gateStopStatuses)[number];
export type GateStop = z.infer<typeof gateStopSchema>;
export type GateStopReason = z.infer<typeof gateStopReasonSchema>;
export type GateStopsQuery = z.input<typeof gateStopsQuerySchema>;
export type GateStops = z.infer<typeof gateStopsSchema>;

/** The newest stop of an expected receipt at the gate, until a newer visit exists. */
export const gateStopSummarySchema = z
  .object({
    gateStopId: id,
    status: z.enum(gateStopStatuses),
    reasonCode: gateStopReasonCode,
    /** The pack's words. Null when the host has none for the code. */
    reasonLabel: z.string().nullable(),
    stoppedAt: z.iso.datetime(),
    decidedAt: z.iso.datetime().nullable(),
  })
  .refine((stop) => (stop.status === 'held') === (stop.decidedAt === null), {
    message: gateStopMessages.heldHasNoDecision,
    path: ['decidedAt'],
  });

export type GateStopSummary = z.infer<typeof gateStopSummarySchema>;
