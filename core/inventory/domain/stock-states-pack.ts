import { stockStateTones } from '@loomtiq/contracts';
import { z } from 'zod';
import { allocationPolicyPackSchema } from './allocation-policy';
import { holdReasonsPackSchema } from './hold-reasons-pack';
import { messageKeySchema } from './message-key';
import { placeZonesPackSchema } from './place-zone';
import { stockStateKeySchema, stockStateRulesSchema } from './stock-state';
import { stockCountPackSchema } from './stock-count-pack';
import { stockHealthPackSchema } from './stock-health-pack';
import { attributeDefinitionsPackSchema, handlingUnitTypesPackSchema } from './tracking-pack';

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
  'allocation-policy': allocationPolicyPackSchema,
  'attribute-definitions': attributeDefinitionsPackSchema,
  'handling-unit-types': handlingUnitTypesPackSchema,
  'hold-reasons': holdReasonsPackSchema,
  'place-zones': placeZonesPackSchema,
  'stock-count': stockCountPackSchema,
  'stock-health': stockHealthPackSchema,
  'stock-states': stockStatesPackSchema,
};
