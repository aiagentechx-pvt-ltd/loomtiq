import { z } from 'zod';
import { code, commandId, inventoryCommandLimits, reference } from './inventory-commands';
import {
  qualityLimits,
  qualityMessages,
  receiptRefSchema,
  receiptResultVerdicts,
} from './quality-request';
import { inspectionVerdicts, standardMeasureSchema } from './quality-inspection';
import { signedQuantitySchema } from './inventory-read';

export {
  receiptFailVerdict,
  receiptRefSchema,
  receiptResultVerdicts,
  requestReceiptResultSchema,
  type ReceiptRef,
  type RequestReceiptResult,
} from './quality-request';

/**
 * adjust: a failed lot of production output stays held to be corrected (ADR-0026, amendment of
 * 25 Dec 2026). QA-T00d adds hold, rework and use_as_is.
 */
export const dispositionActions = ['release', 'reject', 'adjust'] as const;
/** A decision that mixes actions across stock keys is stored as `partial_release`. */
export const storedDispositionActions = [...dispositionActions, 'partial_release'] as const;
/**
 * Asks for more units of the lot, in a new request that follows this one (ADR-0026, amendment of
 * 25 Dec 2026, S5). It moves no stock, so it is not one of `dispositionActions`.
 */
export const inspectMoreAction = 'inspect_more';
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
  assignment: '/v1/quality/requests/{requestId}/assignment',
  disposition: '/v1/quality/requests/{requestId}/disposition',
  receiptResults: '/v1/quality/receipt-results',
  receiptRejections: '/v1/quality/receipt-rejections',
} as const;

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
  heldStockNotCovered: {
    code: 'held_stock_not_covered',
    message: 'More stock is on hold than the open requests cover, so nothing was changed.',
  },
  heldStockShort: {
    code: 'held_stock_short',
    message:
      'Another open request would be left with less stock than it asks for, so nothing was changed.',
  },
  unitNotInRequest: {
    code: 'unit_not_in_request',
    message: 'This stock key is not part of the request.',
  },
  receiptNotFound: {
    code: 'receipt_not_found',
    message: 'No request of this branch belongs to that receipt.',
  },
  receiptNothingToReject: {
    code: 'receipt_nothing_to_reject',
    message: 'Every request of this receipt is already decided.',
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
  inspectMoreAllUnitsInspected: {
    code: 'inspect_more_all_units_inspected',
    message: 'Every unit of the lot already has a result.',
  },
  inspectMoreNeedsFinishedInspection: {
    code: 'inspect_more_needs_finished_inspection',
    message: 'Finish the inspection before asking for more units.',
  },
  secondPersonNeeded: {
    code: 'second_person_needed',
    message: 'A lot that failed needs a second person who captured none of its results.',
  },
  furtherUnitsTooMany: {
    code: 'further_units_too_many',
    message: 'The lot has fewer units without a result than that.',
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

/** Asks for `furtherUnits` more units of the whole request, never a number for each lot. */
export const inspectMoreDecisionSchema = z.object({
  commandId,
  requestId: id,
  expectedRequestVersion: version,
  action: z.literal(inspectMoreAction),
  furtherUnits: z.number().int().min(1),
  reason: reason.nullable().default(null),
});

export const dispositionResultSchema = z.object({
  commandId,
  dispositionId: id,
  version,
  state: z.enum(dispositionStates),
  movementId: id.nullable(),
  /** The request made for the further units. Null for any other decision, and from an older server. */
  followUpRequestId: id.nullable().default(null),
});

export type DecideDispositionInput = z.infer<typeof decideDispositionSchema>;
export type InspectMoreDecisionInput = z.infer<typeof inspectMoreDecisionSchema>;
export type DispositionResult = z.infer<typeof dispositionResultSchema>;

const receiptNote = z
  .string()
  .trim()
  .max(qualityLimits.reasonLength, qualityMessages.reasonTooLong)
  .nullable()
  .default(null);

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

export type RecordReceiptResultInput = z.infer<typeof recordReceiptResultSchema>;
export type ReceiptResultRecorded = z.infer<typeof receiptResultRecordedSchema>;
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

export const unitLastResultLimits = { unitsMax: 50 } as const;

export const unitLastResultPaths = { lastResults: '/v1/quality/unit-last-results' } as const;

/** One code arrives as text and several as a list. It is never split, because a code may hold a comma. */
export const unitLastResultsQuerySchema = z.object({
  handlingUnitCodes: z.preprocess(
    (codes) => (typeof codes === 'string' ? [codes] : codes),
    z.array(reference).min(1).max(unitLastResultLimits.unitsMax),
  ),
});

/** How a handling unit scored in its newest finished inspection. */
export const unitLastResultSchema = z.object({
  handlingUnitCode: reference,
  /** The figures of the unit, in the order and the words of the standard. */
  measures: z.array(standardMeasureSchema.extend({ value: signedQuantitySchema.shape.value })),
  grade: z.string().nullable(),
  verdict: z.enum(inspectionVerdicts),
  finishedAt: z.iso.datetime(),
});

/** A unit without a result, or one of another branch, is left out. */
export const unitLastResultsSchema = z.object({ units: z.array(unitLastResultSchema) });

export type UnitLastResultsQuery = z.infer<typeof unitLastResultsQuerySchema>;
export type UnitLastResult = z.infer<typeof unitLastResultSchema>;
export type UnitLastResults = z.infer<typeof unitLastResultsSchema>;
