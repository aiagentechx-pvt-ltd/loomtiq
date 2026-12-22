import { labelKinds } from '@loomtiq/contracts';
import { labelTemplateSchema } from '@loomtiq/print';
import { z } from 'zod';
import { labelReprintReasonsPackSchema } from './label-reprint-reasons-topic';

/**
 * One layout: for a label kind, and for one handling-unit type or, with no type, every subject of
 * that kind that has no layout of its own. A layout reads the subject's code as the field `code`.
 */
const labelTemplateEntrySchema = z.object({
  kind: z.enum(labelKinds),
  handlingUnitTypeKey: z.string().min(1).nullable(),
  template: labelTemplateSchema,
});

/** The pack topic `label-templates`: the label layouts per kind and handling-unit type (ADR-0033 D5). */
export const labelTemplatesPackSchema = z
  .object({
    templates: z.array(labelTemplateEntrySchema).min(1, 'Templates must list at least one layout.'),
  })
  .superRefine((pack, ctx) => {
    const seen = new Set<string>();
    pack.templates.forEach((entry, index) => {
      const key = `${entry.kind}:${entry.handlingUnitTypeKey ?? ''}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['templates', index],
          message: `Kind "${entry.kind}" with type "${entry.handlingUnitTypeKey ?? 'none'}" is listed more than once.`,
        });
      }
      seen.add(key);
    });
  });

export type LabelTemplateEntry = z.infer<typeof labelTemplateEntrySchema>;

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const labellingPackTopics = {
  'label-templates': labelTemplatesPackSchema,
  'label-reprint-reasons': labelReprintReasonsPackSchema,
};
