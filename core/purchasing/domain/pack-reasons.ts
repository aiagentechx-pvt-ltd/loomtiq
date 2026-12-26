import { inventoryCommandLimits } from '@loomtiq/contracts';
import { z } from 'zod';

const packReasonSchema = z.object({
  code: z.string().regex(new RegExp(`^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`)),
  messageKey: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/, 'Message key is dotted words.'),
});

/** The reasons a pack topic offers a clerk, in the order they are listed. A code is stored, so it is listed once. */
export const packReasonsSchema = z
  .array(packReasonSchema)
  .min(1, 'Reasons must list at least one reason.')
  .superRefine((reasons, ctx) => {
    const reasonCodes = new Set<string>();
    reasons.forEach((reason, index) => {
      if (reasonCodes.has(reason.code)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'code'],
          message: `Reason "${reason.code}" is listed more than once.`,
        });
      }
      reasonCodes.add(reason.code);
    });
  });

/** A reason with its words resolved by the host. */
export interface WordedReason {
  readonly code: string;
  readonly label: string;
}
