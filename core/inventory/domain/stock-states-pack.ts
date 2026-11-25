import { stockStateTones } from '@loomtiq/contracts';
import { z } from 'zod';
import { stockStateKeySchema, stockStateRulesSchema } from './stock-state';

const messageKeySchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/,
    'Message key is dotted words, for example "pack.name.group.key".',
  );

const stockStateLabelSchema = z.object({
  key: stockStateKeySchema,
  messageKey: messageKeySchema,
  tone: z.enum(stockStateTones),
  order: z.number().int().min(0),
});

/** The pack topic `stock-states`: how each state looks, and the rules that give a line its state. */
export const stockStatesPackSchema = z
  .object({
    labels: z.array(stockStateLabelSchema).min(1, 'Labels must list at least one state.'),
    rules: stockStateRulesSchema,
  })
  .superRefine((pack, ctx) => {
    const labelKeys = new Set<string>();
    pack.labels.forEach((label, index) => {
      if (labelKeys.has(label.key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['labels', index, 'key'],
          message: `Label key "${label.key}" is listed more than once.`,
        });
      }
      labelKeys.add(label.key);
    });
    pack.rules.forEach((rule, index) => {
      if (!labelKeys.has(rule.stateKey)) {
        ctx.addIssue({
          code: 'custom',
          path: ['rules', index, 'stateKey'],
          message: `Rule ${index + 1} gives state "${rule.stateKey}", which has no label.`,
        });
      }
    });
  });

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const inventoryPackTopics = {
  'stock-states': stockStatesPackSchema,
};
