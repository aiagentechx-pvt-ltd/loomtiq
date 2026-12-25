import type { ItemAttributeDefinition } from '../domain/pack';

/** One attribute per owner: item only, variant only, and both. */
export const sampleAttributes: ItemAttributeDefinition[] = [
  { code: 'attr_item', messageKey: 'pack.sample.a', appliesTo: ['item'], valueType: 'text' },
  {
    code: 'attr_variant',
    messageKey: 'pack.sample.b',
    appliesTo: ['variant'],
    valueType: 'text',
  },
  {
    code: 'attr_both',
    messageKey: 'pack.sample.c',
    appliesTo: ['item', 'variant'],
    valueType: 'text',
  },
];
