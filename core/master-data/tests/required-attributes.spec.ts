import type { ItemDefinitionTopics } from '../domain/pack';
import { missingRequired } from '../domain/required-attributes';

const definitions: ItemDefinitionTopics = {
  attributes: [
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
  ],
  classes: [
    { code: 'class_item', messageKey: 'pack.sample.d', requiredAttributes: ['attr_item'] },
    { code: 'class_variant', messageKey: 'pack.sample.e', requiredAttributes: ['attr_variant'] },
    { code: 'class_both', messageKey: 'pack.sample.f', requiredAttributes: ['attr_both'] },
  ],
};

const variantWith = (variantCode: string, ...attributeCodes: string[]) => ({
  variantCode,
  attributeCodes,
});

describe('required attributes of a class', () => {
  it('#1459 TC5 reports what an item lacks after the pack added a requirement', () => {
    const item = { itemClass: 'class_item', attributeCodes: [], activeVariants: [] };

    expect(missingRequired(definitions, item)).toEqual([
      { classCode: 'class_item', attributeCode: 'attr_item', variantCode: null },
    ]);
  });

  it('#1459 TC6 checks a variant attribute on each active variant', () => {
    const item = {
      itemClass: 'class_variant',
      attributeCodes: ['attr_variant'],
      activeVariants: [variantWith('S', 'attr_variant'), variantWith('M'), variantWith('L')],
    };

    expect(missingRequired(definitions, item)).toEqual([
      { classCode: 'class_variant', attributeCode: 'attr_variant', variantCode: 'M' },
      { classCode: 'class_variant', attributeCode: 'attr_variant', variantCode: 'L' },
    ]);
    expect(missingRequired(definitions, { ...item, activeVariants: [] })).toEqual([]);
  });

  it.each([
    {
      name: 'the item has a value',
      attributeCodes: ['attr_both'],
      activeVariants: [variantWith('S')],
      missing: [],
    },
    {
      name: 'every active variant has its own',
      attributeCodes: [],
      activeVariants: [variantWith('S', 'attr_both')],
      missing: [],
    },
    {
      name: 'nothing has a value',
      attributeCodes: [],
      activeVariants: [],
      missing: [{ classCode: 'class_both', attributeCode: 'attr_both', variantCode: null }],
    },
    {
      name: 'one of two active variants has its own',
      attributeCodes: [],
      activeVariants: [variantWith('S', 'attr_both'), variantWith('M')],
      missing: [{ classCode: 'class_both', attributeCode: 'attr_both', variantCode: 'M' }],
    },
  ])('#1459 TC6 checks an attribute for both when $name', ({ missing, ...values }) => {
    expect(missingRequired(definitions, { itemClass: 'class_both', ...values })).toEqual(missing);
  });

  it.each([null, 'class_removed'])('#1459 TC9 requires nothing for the class %s', (itemClass) => {
    const item = { itemClass, attributeCodes: [], activeVariants: [variantWith('S')] };

    expect(missingRequired(definitions, item)).toEqual([]);
  });
});
