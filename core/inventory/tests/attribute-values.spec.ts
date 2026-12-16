import { missingRequiredAtReceipt } from '../domain/attribute-values';
import {
  checkAttributeValues,
  attributeDefinitionsPackSchema,
  handlingUnitTypesPackSchema,
  type AttributeDefinition,
  type HandlingUnitType,
} from '../domain';

const sources = ['supplier', 'measured'];

function define(code: string, fields: Record<string, unknown>): unknown {
  return {
    code,
    messageKey: `pack.${code}`,
    appliesTo: ['lot', 'handling_unit'],
    sources,
    ...fields,
  };
}

const definitions: AttributeDefinition[] = attributeDefinitionsPackSchema.parse({
  attributes: [
    define('attr_text', { valueType: 'text' }),
    define('attr_decimal', { valueType: 'decimal', unitCode: 'KGM' }),
    define('attr_whole', { valueType: 'decimal', unitCode: 'H87' }),
    define('attr_date', { valueType: 'date' }),
    define('attr_flag', { valueType: 'boolean' }),
    define('attr_choice', {
      valueType: 'enumerated',
      allowedValues: [{ value: 'one', messageKey: 'pack.one' }],
    }),
    define('attr_lot_only', { valueType: 'text', appliesTo: ['lot'] }),
    define('attr_supplier_only', { valueType: 'text', sources: ['supplier'] }),
  ],
}).attributes;

const good = [
  { code: 'attr_text', value: 'abc', source: 'supplier' },
  { code: 'attr_decimal', value: '-12.250000', unit: 'KGM', source: 'measured' },
  { code: 'attr_whole', value: '3', unit: 'H87', source: 'supplier' },
  { code: 'attr_date', value: '2026-02-28', source: 'supplier' },
  { code: 'attr_flag', value: 'false', source: 'supplier' },
  { code: 'attr_choice', value: 'one', source: 'supplier' },
] as const;

function problemsOf(
  value: { code: string; value: string; unit?: string; source: string },
  target: 'lot' | 'handling_unit' = 'lot',
) {
  return checkAttributeValues(definitions, {
    target,
    values: [value as (typeof good)[number]],
  }).map((found) => found.problem);
}

describe('attribute values', () => {
  it('INV-M2-T09 names lot attributes required at receipt that the list omits', () => {
    const required = attributeDefinitionsPackSchema.parse({
      attributes: [
        define('attr_a', { valueType: 'text', requiredAtReceipt: true, appliesTo: ['lot'] }),
        define('attr_b', { valueType: 'text', requiredAtReceipt: true, appliesTo: ['lot'] }),
        define('attr_c', { valueType: 'text', requiredAtReceipt: false, appliesTo: ['lot'] }),
      ],
    }).attributes;
    expect(missingRequiredAtReceipt(required, ['attr_a'])).toEqual(['attr_b']);
    expect(missingRequiredAtReceipt(required, ['attr_b', 'attr_a'])).toEqual([]);
    expect(missingRequiredAtReceipt(definitions, ['attr_text'])).toEqual([]);
  });

  it('INV-M2-T09 accepts a decimal the quantity column can hold', () => {
    expect(
      problemsOf({
        code: 'attr_decimal',
        value: '10000000000000',
        unit: 'KGM',
        source: 'supplier',
      }),
    ).toEqual([]);
  });

  it('INV-M2-T05b TC1 accepts one good value of each type on a lot and on a handling unit', () => {
    expect(checkAttributeValues(definitions, { target: 'lot', values: good })).toEqual([]);
    expect(checkAttributeValues(definitions, { target: 'handling_unit', values: good })).toEqual(
      [],
    );
  });

  it('INV-M2-T05b TC2 names each kind of bad value', () => {
    expect(problemsOf({ code: 'attr_unknown', value: 'x', source: 'supplier' })).toEqual([
      'attribute_not_defined',
    ]);
    expect(
      problemsOf({ code: 'attr_lot_only', value: 'x', source: 'supplier' }, 'handling_unit'),
    ).toEqual(['attribute_not_defined']);
    expect(problemsOf({ code: 'attr_supplier_only', value: 'x', source: 'measured' })).toEqual([
      'attribute_source_not_allowed',
    ]);
    const invalid = [
      { code: 'attr_decimal', value: '1', unit: 'GRM' },
      { code: 'attr_decimal', value: '1' },
      { code: 'attr_decimal', value: '1e3', unit: 'KGM' },
      { code: 'attr_decimal', value: '1.1234567', unit: 'KGM' },
      { code: 'attr_whole', value: '1.5', unit: 'H87' },
      { code: 'attr_date', value: '2026-02-30' },
      { code: 'attr_flag', value: 'yes' },
      { code: 'attr_choice', value: 'two' },
      { code: 'attr_text', value: 'x', unit: 'KGM' },
      { code: 'attr_text', value: '' },
      { code: 'attr_decimal', value: '100000000000000', unit: 'KGM' },
    ];
    invalid.forEach((value) => {
      expect(problemsOf({ ...value, source: 'supplier' })).toEqual(['attribute_value_invalid']);
    });
  });

  it('INV-M2-T05c TC3 refuses an attribute the handling-unit type does not list', () => {
    const handlingUnitTypes: HandlingUnitType[] = handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_box',
          messageKey: 'pack.type.box',
          maxContentKeys: 1,
          attributes: ['attr_text'],
        },
      ],
    }).types;

    expect(
      checkAttributeValues(definitions, {
        target: 'handling_unit',
        handlingUnitTypeKey: 'type_box',
        handlingUnitTypes,
        values: [{ code: 'attr_decimal', value: '1.000000', unit: 'KGM', source: 'measured' }],
      }),
    ).toEqual([{ index: 0, attributeCode: 'attr_decimal', problem: 'attribute_not_defined' }]);
    expect(
      checkAttributeValues(definitions, {
        target: 'handling_unit',
        handlingUnitTypeKey: 'type_box',
        handlingUnitTypes,
        values: [{ code: 'attr_text', value: 'ok', source: 'supplier' }],
      }),
    ).toEqual([]);
    expect(
      checkAttributeValues(definitions, {
        target: 'handling_unit',
        handlingUnitTypeKey: 'type_missing',
        handlingUnitTypes,
        values: [{ code: 'attr_decimal', value: '1.000000', unit: 'KGM', source: 'measured' }],
      }),
    ).toEqual([{ index: 0, attributeCode: 'attr_decimal', problem: 'attribute_not_defined' }]);
  });

  it('INV-M2-T05b TC3 gives one problem per bad value with its index', () => {
    const values = [
      good[0],
      { code: 'attr_flag', value: 'yes', source: 'supplier' as const },
      good[3],
      { code: 'attr_unknown', value: 'x', source: 'supplier' as const },
    ];
    expect(checkAttributeValues(definitions, { target: 'lot', values })).toEqual([
      { index: 1, attributeCode: 'attr_flag', problem: 'attribute_value_invalid' },
      { index: 3, attributeCode: 'attr_unknown', problem: 'attribute_not_defined' },
    ]);
  });
});
