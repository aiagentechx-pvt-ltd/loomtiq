import { z } from 'zod';
import {
  code,
  commandId,
  commandIdEnvelope,
  inventoryCommandLimits,
  inventoryCommandMessages,
  linesOf,
  positiveQuantity,
} from './inventory-commands';
import { reasonRef } from './purchasing-package-weight';
import { purchasingMessages, version } from './purchasing-read';
import { id } from './purchasing-refs';

/** How a quantity that will not come is settled. Nothing arrived, so there is nothing to return or inspect. */
export const closeRestDecisions = ['accept', 'claim'] as const;

const closedLine = z.object({
  expectedReceiptLineId: id,
  /** All that is still expected on the line, as it was read. */
  quantity: positiveQuantity,
  decision: z.enum(closeRestDecisions),
  /** From the edition's reasons for closing a rest. */
  reasonCode: code,
  note: z
    .string()
    .max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong)
    .nullable()
    .default(null),
});

/** Closes what is still expected on an expected receipt. It edits no goods receipt and closes no order line. */
export const closeExpectedReceiptRestSchema = z.object({
  ...commandIdEnvelope,
  expectedReceiptId: id,
  expectedVersion: version,
  lines: linesOf(closedLine).refine(
    (lines) =>
      new Set(lines.map((line) => line.expectedReceiptLineId.toLowerCase())).size === lines.length,
    { message: purchasingMessages.duplicateLine },
  ),
});

export const closeExpectedReceiptRestResultSchema = z.object({
  commandId,
  expectedReceiptId: id,
  version,
  /** Nothing is still expected once the rest is closed. */
  status: z.literal('received'),
});

/** Without a row the edition gives no reasons, so no rest can be closed. */
export const restClosureReasonsSchema = z.object({ rows: z.array(reasonRef) });

export const closeRestErrors = {
  restDoesNotMatch: {
    code: 'rest_does_not_match',
    message: 'What is still expected has changed. Reload it, then close all of it.',
  },
  restReasonUnknown: {
    code: 'rest_reason_unknown',
    message: "This reason is not one of the edition's reasons for closing a rest.",
  },
} as const;

export type CloseExpectedReceiptRestInput = z.infer<typeof closeExpectedReceiptRestSchema>;
export type CloseExpectedReceiptRestResult = z.infer<typeof closeExpectedReceiptRestResultSchema>;
export type CloseRestDecision = (typeof closeRestDecisions)[number];
export type RestClosureReasons = z.infer<typeof restClosureReasonsSchema>;
