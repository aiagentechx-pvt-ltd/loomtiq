import { z } from 'zod';
import { code } from './inventory-commands';

export const holdReasonPaths = { holdReasons: '/v1/inventory/hold-reasons' } as const;

/** Quality's own reason: a person cannot choose it, and only quality lets the stock go (ADR-0026 Q1). */
export const qualityHoldReasonCode = 'awaiting_qc';

/** The reason on the movement that frees stock a person held: a status change always needs one. */
export const holdReleasedReasonCode = 'hold_released';

/** Codes the system writes itself, so a history never mixes them up with a person's reason. */
const reservedReasonCodes: readonly string[] = [qualityHoldReasonCode, holdReleasedReasonCode];

export const holdReasonMessages = {
  reserved: `The reasons ${reservedReasonCodes.join(' and ')} are set by the system. Choose another one.`,
} as const;

/** Why a person holds stock. The codes come from the pack. */
export const holdReasonCodeSchema = code.refine(
  (reasonCode) => !reservedReasonCodes.includes(reasonCode),
  { message: holdReasonMessages.reserved },
);

/** One reason from the pack's list: its code, the key of its words, and the words the server resolved. */
export const holdReasonSchema = z.object({
  code: holdReasonCodeSchema,
  messageKey: z.string().min(1),
  label: z.string().min(1),
});

/** The reasons a person can hold stock for; empty when the edition lists none. */
export const holdReasonListSchema = z.object({ reasons: z.array(holdReasonSchema) });

export type HoldReason = z.infer<typeof holdReasonSchema>;
export type HoldReasonList = z.infer<typeof holdReasonListSchema>;
