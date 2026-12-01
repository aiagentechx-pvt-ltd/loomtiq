import { z } from 'zod';
import { commandId } from './inventory-commands';
import { qualityLimits, qualityMessages } from './quality-request';

/** The slice has two actions. QA-T00d adds hold, rework and use_as_is. */
export const dispositionActions = ['release', 'reject'] as const;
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

export const dispositionMessages = { rejectNeedsReason: 'Say why the lot is rejected.' } as const;

export const qualityDecisionErrors = {
  requestNotReady: {
    code: 'request_not_ready',
    message: 'The request is not waiting for a decision.',
  },
  stockNotInHold: {
    code: 'stock_not_in_hold',
    message: 'The stock is no longer on hold, so it cannot be changed.',
  },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const reason = z
  .string()
  .trim()
  .min(1, qualityMessages.reasonRequired)
  .max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

/** One step: no draft, no approval. Replaced by QA-T00d's save, submit and approve. */
export const decideDispositionSchema = z
  .object({
    commandId,
    requestId: id,
    expectedRequestVersion: version,
    action: z.enum(dispositionActions),
    reason: reason.nullable().default(null),
  })
  .refine((command) => command.action !== 'reject' || command.reason !== null, {
    message: dispositionMessages.rejectNeedsReason,
    path: ['reason'],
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
