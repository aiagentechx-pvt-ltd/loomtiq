import { z } from 'zod';
import { commandId, inventoryCommandLimits, reference } from './inventory-commands';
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
  unitNotInRequest: {
    code: 'unit_not_in_request',
    message: 'This stock key is not part of the request.',
  },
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
