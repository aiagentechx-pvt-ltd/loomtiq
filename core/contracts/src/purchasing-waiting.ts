import { z } from 'zod';
import { gateStopReasonCode } from './gate-stop';
import { moneySchema } from './money';
import { count, id } from './purchasing-refs';

export const waitingLimits = { freeMinutesMax: 1440, expectedReceiptsPerReadMax: 50 } as const;
export const waitingPhases = ['waiting', 'unloading', 'unloaded'] as const;
export const waitingReadPaths = { status: '/v1/purchasing/waiting-status' } as const;

const waitingMessages = {
  expectedReceiptsRepeated: 'An expected receipt appears twice.',
};

export const freeMinutes = z.number().int().min(0).max(waitingLimits.freeMinutesMax);

/** What a supplier gets before waiting is charged, and the rate for each hour after. */
export const waitingTermsSchema = z.object({ freeMinutes, ratePerHour: moneySchema });

/** The charge recorded when the goods receipt of a visit is confirmed. One per visit. */
export const waitingChargeSchema = z.object({
  id,
  gateVisitId: id,
  gateInAt: z.iso.datetime(),
  unloadingStartedAt: z.iso.datetime(),
  waitingSeconds: count,
  freeMinutes: count,
  chargeableMinutes: count,
  ratePerHour: moneySchema,
  amount: moneySchema,
});

/** The stop the visit was let in from. Time held is never charged. */
export const heldStopSchema = z.object({
  gateStopId: id,
  reasonCode: gateStopReasonCode,
  /** The pack's words. Null when the host has none for the code. */
  reasonLabel: z.string().nullable(),
  stoppedAt: z.iso.datetime(),
  /** Whole seconds from the stop to the gate-in. */
  heldSeconds: count,
});

/** The waiting so far of one visit, as of `asOf`. */
export const waitingStatusSchema = z.object({
  expectedReceiptId: id,
  gateVisitId: id,
  gateInAt: z.iso.datetime(),
  gateOutAt: z.iso.datetime().nullable(),
  asOf: z.iso.datetime(),
  phase: z.enum(waitingPhases),
  /** Null when this supplier has no terms here. */
  terms: waitingTermsSchema.nullable(),
  waitingSeconds: count,
  chargeableMinutes: count,
  /** Null without terms. */
  amount: moneySchema.nullable(),
  /** Null for a vehicle that was let in at once. */
  heldStop: heldStopSchema.nullable().default(null),
});

/** `id1,id2` in a query string, or an array. */
function idsFromQuery(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export const waitingStatusQuerySchema = z.object({
  expectedReceiptIds: z.preprocess(
    idsFromQuery,
    z
      .array(id)
      .min(1)
      .max(waitingLimits.expectedReceiptsPerReadMax)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: waitingMessages.expectedReceiptsRepeated,
      }),
  ),
});

export const waitingStatusPageSchema = z.object({ rows: z.array(waitingStatusSchema) });

export type WaitingTerms = z.infer<typeof waitingTermsSchema>;
export type WaitingCharge = z.infer<typeof waitingChargeSchema>;
export type HeldStop = z.infer<typeof heldStopSchema>;
export type WaitingStatus = z.infer<typeof waitingStatusSchema>;
export type WaitingStatusQuery = z.infer<typeof waitingStatusQuerySchema>;
export type WaitingStatusPage = z.infer<typeof waitingStatusPageSchema>;
