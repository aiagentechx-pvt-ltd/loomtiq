import { z } from 'zod';
import { code } from './inventory-commands';
import { quantitySchema, signedDecimal } from './inventory-read';
import { inspectionVerdicts } from './quality-inspection';
import { inspectionKinds } from './quality-request';
import { inspectMoreAction, storedDispositionActions, dispositionActions } from './quality-result';

export const qualityEventNames = {
  lotResultRecorded: 'quality.lot_result_recorded.v1',
  dispositionPosted: 'quality.disposition_posted.v1',
} as const;

const id = z.uuid();

/** What both events say of the lot. Codes and ids only: no person and no free text. */
const lotEventShape = {
  eventId: id,
  occurredAt: z.iso.datetime(),
  branchId: id,
  requestId: id,
  /** The request of the lot's first inspection: this one, unless it is a further round of the lot. */
  firstRequestId: id,
  /** Whether the lot was decided for good before, and is now inspected again. It is no second lot. */
  isReinspection: z.boolean(),
  requestKind: z.enum(inspectionKinds),
  /** Null when no supplier sent the lot, as for what production made. */
  supplierId: id.nullable(),
  itemId: id,
  /** The item's class when the event was written. Null when it has none. */
  itemClass: z.string().min(1).nullable(),
  /** The branch's date of the result or the decision, or the date in UTC from a host that knows no branch dates. */
  businessDate: z.iso.date(),
};

/**
 * Published when a lot result is stored, in the same transaction, from the outbox, at least once.
 * Consumers deduplicate on `eventId`.
 */
export const lotResultRecordedEventSchema = z.object({
  ...lotEventShape,
  verdict: z.enum(inspectionVerdicts),
  /** The figure that the standard names as its headline. Null when it names none. */
  headline: z.object({ code, value: signedDecimal }).nullable(),
});

/**
 * Published when a decision on a lot is stored, in the same transaction, from the outbox, at least
 * once. Consumers deduplicate on `eventId`.
 */
export const dispositionPostedEventSchema = z.object({
  ...lotEventShape,
  dispositionId: id,
  /** Whether the lot was judged before this decision, in this round or an earlier one. */
  hasLotResult: z.boolean(),
  action: z.enum([...storedDispositionActions, inspectMoreAction]),
  /** One for each stock key, or the whole lot when the request names no stock. */
  parts: z
    .array(
      z.object({
        action: z.enum([...dispositionActions, inspectMoreAction]),
        quantity: quantitySchema,
      }),
    )
    .min(1),
});

export type LotResultRecordedEvent = z.infer<typeof lotResultRecordedEventSchema>;
export type DispositionPostedEvent = z.infer<typeof dispositionPostedEventSchema>;
