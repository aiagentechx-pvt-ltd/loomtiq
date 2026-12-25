import type { AttributeValue } from '@loomtiq/contracts';
import { resolveVariantAttributes } from '../application/attribute-resolve';
import type { ItemDefinitionTopics } from '../domain/pack';
import { sampleAttributes } from './sample-attributes';

const definitions: ItemDefinitionTopics = { attributes: sampleAttributes, classes: [] };

function text(code: string, from: AttributeValue['from'], value = 'x'): AttributeValue {
  return { code, from, valueType: 'text', value, unit: null };
}

describe('the values that apply to a variant', () => {
  it("#1461 TC3 prefers the variant's own value where a code applies to both", () => {
    const own = [text('attr_both', 'variant', 'own')];
    const item = [text('attr_both', 'item', 'shared')];

    expect(resolveVariantAttributes(definitions, { own, item })).toEqual(own);
  });

  it("#1461 TC4 returns the item's value when the variant has none of its own", () => {
    const item = [text('attr_both', 'item')];

    expect(resolveVariantAttributes(definitions, { own: [], item })).toEqual(item);
  });

  it('#1461 TC5 leaves an item-only code off, and adds a variant-only code only with a value', () => {
    const own = [text('attr_variant', 'variant')];
    const item = [text('attr_item', 'item')];

    expect(resolveVariantAttributes(definitions, { own: [], item })).toEqual([]);
    expect(resolveVariantAttributes(definitions, { own, item })).toEqual(own);
  });

  it('#1461 TC7 keeps an own value whose code the pack no longer defines', () => {
    const own = [text('attr_removed', 'variant')];

    expect(resolveVariantAttributes(definitions, { own, item: [] })).toEqual(own);
  });
});
