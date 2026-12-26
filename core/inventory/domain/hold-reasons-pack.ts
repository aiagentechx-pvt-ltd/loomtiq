import { holdReasonCodeSchema } from '@loomtiq/contracts';
import { z } from 'zod';
import { messageKeySchema } from './message-key';

const holdReasonEntrySchema = z.object({
  code: holdReasonCodeSchema,
  messageKey: messageKeySchema,
});

/** The pack topic `hold-reasons`: why a person can put stock on hold. */
export const holdReasonsPackSchema = z
  .object({
    reasons: z.array(holdReasonEntrySchema).min(1, 'Reasons must list at least one reason.'),
  })
  .superRefine((pack, ctx) => {
    const seenCodes = new Set<string>();
    pack.reasons.forEach((reason, index) => {
      if (seenCodes.has(reason.code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['reasons', index, 'code'],
          message: `Reason "${reason.code}" is listed more than once.`,
        });
      }
      seenCodes.add(reason.code);
    });
  });

export type HoldReasonsPack = z.infer<typeof holdReasonsPackSchema>;
