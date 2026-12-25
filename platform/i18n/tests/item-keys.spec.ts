import { describe, expect, it } from 'vitest';
import { en } from '../src/en';

const screenKeys = [
  'item.title',
  'item.new',
  'item.edit',
  'item.import',
  'item.col.code',
  'item.col.name',
  'item.col.class',
  'item.col.unit',
  'item.col.status',
  'item.chip.incomplete',
  'item.filter.class',
  'item.filter.incomplete',
  'item.field.code',
  'item.field.name',
  'item.field.baseUnit',
  'item.field.baseDecimals',
  'item.field.roundMode',
  'item.field.class',
  'item.field.noClass',
  'item.attributes.title',
  'item.attributes.missing',
  'item.attributes.clear',
  'item.variants.title',
  'item.variants.new',
  'item.variant.field.code',
  'item.variant.field.label',
  'item.variant.field.sku',
  'item.variant.field.gtin',
  'item.variant.from.item',
  'item.variant.from.variant',
  'item.import.title',
  'item.import.template',
  'item.import.choose',
  'item.import.preview',
  'item.import.commit',
  'item.import.rowOk',
  'item.import.rowRefused',
];

const industryClientOrCountryWord =
  /\b(apparel|garment|fabric|cotton|cutting|sewing|paint|pigment|solvent|tint|pharma|drug|brewery|india|bangladesh|sri lanka|gst|hsn)/i;

const itemMessages = Object.entries(en).filter(([key]) => key.startsWith('item.'));

describe('item screen words', () => {
  it('#1469 TC1 has a word for every item, variant and import key', () => {
    const wordByKey = new Map<string, string>(itemMessages);

    expect(screenKeys.filter((key) => !wordByKey.get(key)?.trim())).toEqual([]);
  });

  it('#1469 TC1 keeps the values that the missing-attributes and refused-row messages fill in', () => {
    expect(en['item.attributes.missing']).toBe('Needed for this class: {codes}');
    expect(en['item.import.rowRefused']).toBe('Row {row}, column {column}: {reason}');
  });

  it('#1469 TC3 names no industry, client or country', () => {
    expect(
      itemMessages.filter(([key, words]) => industryClientOrCountryWord.test(`${key} ${words}`)),
    ).toEqual([]);
  });
});
