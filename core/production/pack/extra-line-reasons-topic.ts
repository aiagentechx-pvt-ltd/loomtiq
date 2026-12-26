import { addExtraLineCommandSchema } from '@loomtiq/contracts';
import { z } from 'zod';

const MESSAGE_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

/** One reason for a line beyond the recipe: its code, and the key of the words a screen shows. */
const extraLineReasonSchema = z.object({
  code: addExtraLineCommandSchema.shape.reasonCode,
  messageKey: z
    .string()
    .regex(MESSAGE_KEY_PATTERN, 'Message key is dotted words, for example "pack.name.group.key".'),
});

/** The pack topic `production-extra-reasons`: why an order may take more than its recipe (ADR-0039 D5). */
export const extraLineReasonsPackSchema = z.object({
  reasons: z
    .array(extraLineReasonSchema)
    .min(1, 'Reasons must list at least one reason.')
    .superRefine((reasons, ctx) => {
      for (const [index, { code }] of reasons.entries()) {
        if (reasons.findIndex((reason) => reason.code === code) < index) {
          const message = `Reason "${code}" is listed more than once.`;
          ctx.addIssue({ code: 'custom', path: [index], message });
        }
      }
    }),
});

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const productionPackTopics = {
  'production-extra-reasons': extraLineReasonsPackSchema,
};

export type ExtraLineReason = z.infer<typeof extraLineReasonSchema>;
