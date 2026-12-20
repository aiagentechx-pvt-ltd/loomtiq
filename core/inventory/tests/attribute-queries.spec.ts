import { toStockAttribute, type StoredAttributeValue } from '../infra/attribute-queries';

function stored(fields: Partial<StoredAttributeValue>): StoredAttributeValue {
  return {
    attributeCode: 'attr_a',
    valueType: 'text',
    valueText: null,
    valueDecimal: null,
    valueUnit: null,
    valueDate: null,
    valueBool: null,
    source: 'measured',
    ...fields,
  };
}

describe('stored attribute values read as strings', () => {
  it('INV-FA02 TC5 a decimal is a plain string with its unit', () => {
    expect(
      toStockAttribute(
        stored({ valueType: 'decimal', valueDecimal: '98.500000', valueUnit: 'MTR' }),
      ),
    ).toEqual({ code: 'attr_a', value: '98.5', unit: 'MTR', source: 'measured' });
  });

  it('INV-FA02 TC5 a date is YYYY-MM-DD', () => {
    expect(toStockAttribute(stored({ valueType: 'date', valueDate: '2026-12-21' })).value).toBe(
      '2026-12-21',
    );
  });

  it('INV-FA02 TC5 a boolean is "true" or "false"', () => {
    expect(toStockAttribute(stored({ valueType: 'boolean', valueBool: true })).value).toBe('true');
    expect(toStockAttribute(stored({ valueType: 'boolean', valueBool: false })).value).toBe(
      'false',
    );
  });

  it('INV-FA02 TC5 text and enumerated values pass through', () => {
    expect(toStockAttribute(stored({ valueText: 'red', source: 'supplier' }))).toEqual({
      code: 'attr_a',
      value: 'red',
      source: 'supplier',
    });
    expect(toStockAttribute(stored({ valueType: 'enumerated', valueText: 'dark' })).value).toBe(
      'dark',
    );
  });

  it('INV-FA02 TC5 a missing value column names the attribute and its type', () => {
    expect(() => toStockAttribute(stored({ valueType: 'date' }))).toThrow(
      'Attribute attr_a is stored as date but its value column is empty.',
    );
  });
});
