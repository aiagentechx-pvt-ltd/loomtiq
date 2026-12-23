import { z } from 'zod';
import { code, commandId, inventoryCommandLimits, reference } from './inventory-commands';
import { qualityLimits, qualityMessages } from './quality-request';

/** The slice has two actions. QA-T00d adds hold, rework and use_as_is. */
export const dispositionActions = ['release', 'reject'] as const;
/** A decision that mixes actions across stock keys is stored as `partial_release`. */
export const storedDispositionActions = [...dispositionActions, 'partial_release'] as const;
/** The slice produces `posted` (stock moved) and `recorded` (no stock key to move). */
export const dispositionStates = [
  'draft',
  'submitted',
  'awaiting_approval',
  'approved',
  'posting',
  'posted',
  'recorded',
  'refused',
  'cancelled',
] as const;
export const postingStates = ['not_applicable', 'pending', 'posted', 'failed'] as const;

export const qualityCommandPaths = {
  disposition: '/v1/quality/requests/{requestId}/disposition',
  receiptResults: '/v1/quality/receipt-results',
  receiptRejections: '/v1/quality/receipt-rejections',
} as const;

/** A receipt result is pass or fail. A lot result may also be within_tolerance. */
export const receiptResultVerdicts = ['pass', 'fail'] as const;

export const dispositionMessages = {
  rejectNeedsReason: 'Say why the lot is rejected.',
  unitActionRepeated: 'Each stock key appears once in the unit actions.',
} as const;

export const qualityDecisionErrors = {
  requestNotReady: {
    code: 'request_not_ready',
    message: 'The request is not waiting for a decision.',
  },
  stockNotInHold: {
    code: 'stock_not_in_hold',
    message: 'The stock is no longer on hold, so it cannot be changed.',
  },
  lotResultFailed: {
    code: 'lot_result_failed',
    message: 'The lot failed its inspection, so it cannot be released.',
  },
  unitResultFailed: {
    code: 'unit_result_failed',
    message: 'A unit that failed its inspection cannot be released.',
  },
  unitNotInRequest: {
    code: 'unit_not_in_request',
    message: 'This stock key is not part of the request.',
  },
  receiptNotFound: {
    code: 'receipt_not_found',
    message: 'No request of this branch belongs to that receipt.',
  },
  receiptResultExists: {
    code: 'receipt_result_exists',
    message: 'This receipt already has a result.',
  },
  receiptAlreadyReleased: {
    code: 'receipt_already_released',
    message: 'A request of this receipt was already released.',
  },
  receiptResultFailed: {
    code: 'receipt_result_failed',
    message: 'This receipt failed, so it cannot be released.',
  },
} as const;

export const receiptMessages = {
  failNeedsReason: 'Say why the receipt failed.',
} as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const reason = z
  .string()
  .trim()
  .min(1, qualityMessages.reasonRequired)
  .max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

/** The action for one stock key of a split decision. */
export const decisionUnitActionSchema = z.object({
  stockKeyId: reference,
  action: z.enum(dispositionActions),
});

/** One step: no draft, no approval. Replaced by QA-T00d's save, submit and approve. */
export const decideDispositionSchema = z
  .object({
    commandId,
    requestId: id,
    expectedRequestVersion: version,
    action: z.enum(dispositionActions),
    reason: reason.nullable().default(null),
    unitActions: z.array(decisionUnitActionSchema).max(inventoryCommandLimits.linesMax).default([]),
  })
  .superRefine((command, context) => {
    const seenStockKeys = new Set<string>();
    command.unitActions.forEach((unitAction, index) => {
      // The same id in another letter case is the same stock key.
      const stockKeyId = unitAction.stockKeyId.toLowerCase();
      if (seenStockKeys.has(stockKeyId)) {
        context.addIssue({
          code: 'custom',
          message: dispositionMessages.unitActionRepeated,
          path: ['unitActions', index, 'stockKeyId'],
        });
      }
      seenStockKeys.add(stockKeyId);
    });
    const rejects =
      command.action === 'reject' || command.unitActions.some(({ action }) => action === 'reject');
    if (rejects && command.reason === null) {
      context.addIssue({
        code: 'custom',
        message: dispositionMessages.rejectNeedsReason,
        path: ['reason'],
      });
    }
  });

export const dispositionResultSchema = z.object({
  commandId,
  dispositionId: id,
  version,
  state: z.enum(dispositionStates),
  movementId: id.nullable(),
});

export type DecideDispositionInput = z.infer<typeof decideDispositionSchema>;
export type DispositionResult = z.infer<typeof dispositionResultSchema>;

const receiptNote = z
  .string()
  .trim()
  .max(qualityLimits.reasonLength, qualityMessages.reasonTooLong)
  .nullable()
  .default(null);

/** The receipt is the request's source without the line: one GRN or ASN, not one line of it. */
export const receiptRefSchema = z.object({
  module: code,
  type: code,
  id: reference,
});

export const recordReceiptResultSchema = z
  .object({
    commandId,
    receipt: receiptRefSchema,
    verdict: z.enum(receiptResultVerdicts),
    reasonCode: code.nullable().default(null),
    note: receiptNote,
  })
  .superRefine((command, context) => {
    if (command.verdict === 'fail' && command.reasonCode === null) {
      context.addIssue({
        code: 'custom',
        message: receiptMessages.failNeedsReason,
        path: ['reasonCode'],
      });
    }
  });

export const receiptResultRecordedSchema = z.object({
  commandId,
  receiptResultId: id,
  verdict: z.enum(receiptResultVerdicts),
});

export const requestReceiptResultSchema = z.object({
  verdict: z.enum(receiptResultVerdicts),
  reasonCode: code.nullable(),
  recordedAt: z.iso.datetime(),
  recordedBy: z.string(),
});

export type RecordReceiptResultInput = z.infer<typeof recordReceiptResultSchema>;
export type ReceiptResultRecorded = z.infer<typeof receiptResultRecordedSchema>;
export type RequestReceiptResult = z.infer<typeof requestReceiptResultSchema>;

/** One command rejects every undecided request of a receipt. The branch comes from the signed-in scope. */
export const rejectReceiptSchema = z.object({
  commandId,
  receipt: receiptRefSchema,
  reasonCode: code,
  note: receiptNote,
});

export const receiptRejectedSchema = z.object({
  commandId,
  rejected: z.array(
    z.object({
      requestId: id,
      dispositionId: id,
      movementId: id.nullable(),
    }),
  ),
  skipped: z.array(
    z.object({
      requestId: id,
      number: z.string(),
    }),
  ),
});

export type RejectReceiptInput = z.infer<typeof rejectReceiptSchema>;
export type ReceiptRejected = z.infer<typeof receiptRejectedSchema>;
