import { z } from 'zod';
import { code } from './inventory-commands';

export const holdReasonPaths = { holdReasons: '/v1/inventory/hold-reasons' } as const;

/** Only the server holds stock for this reason, and only quality lets it go (ADR-0026 Q1). */
export const qualityHoldReasonCode = 'awaiting_qc';

/** The reason code of the movement that frees stock a person held. */
export const holdReleasedReasonCode = 'hold_released';

export const holdReasonMessages = {
  reserved: `"${qualityHoldReasonCode}" is quality's own reason. Choose another reason.`,
} as const;

/** Why a person holds stock. The codes come from the pack. */
export const holdReasonCodeSchema = code.refine(
  (reasonCode) => reasonCode !== qualityHoldReasonCode,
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
