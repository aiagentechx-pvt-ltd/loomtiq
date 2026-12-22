import { reprintLabelsCommandSchema } from '@loomtiq/contracts';
import { z } from 'zod';

const MESSAGE_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

/** One reason a label may be printed again: its code, and the key of the words a screen shows. */
const reprintReasonEntrySchema = z.object({
  code: reprintLabelsCommandSchema.shape.reasonCode,
  messageKey: z
    .string()
    .regex(MESSAGE_KEY_PATTERN, 'Message key is dotted words, for example "pack.name.group.key".'),
});

/** The pack topic `label-reprint-reasons`: the reasons a supervisor can give for a reprint (ADR-0033 D4). */
export const labelReprintReasonsPackSchema = z
  .object({
    reasons: z.array(reprintReasonEntrySchema).min(1, 'Reasons must list at least one reason.'),
  })
  .superRefine((pack, ctx) => {
    const seen = new Set<string>();
    pack.reasons.forEach((entry, index) => {
      if (seen.has(entry.code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['reasons', index],
          message: `Reason "${entry.code}" is listed more than once.`,
        });
      }
      seen.add(entry.code);
    });
  });

export type ReprintReasonEntry = z.infer<typeof reprintReasonEntrySchema>;
