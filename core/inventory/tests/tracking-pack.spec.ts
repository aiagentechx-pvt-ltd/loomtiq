import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inventoryPackTopics } from '../domain';
import {
  attributeDefinitionsPackSchema,
  checkTrackingPack,
  handlingUnitTypesPackSchema,
} from '../domain/tracking-pack';

const attribute = {
  code: 'attr_a',
  messageKey: 'pack.attr.a',
  appliesTo: ['lot'],
  valueType: 'text',
  sources: ['supplier'],
};

const box = {
  key: 'type_box',
  messageKey: 'pack.type.box',
  maxContentKeys: 1,
};

function issuesOf(
  schema: typeof attributeDefinitionsPackSchema | typeof handlingUnitTypesPackSchema,
  input: unknown,
) {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

function attributesWith(changes: Record<string, unknown>) {
  return { attributes: [{ ...attribute, ...changes }] };
}

function typesChain(length: number) {
  return {
    types: Array.from({ length }, (_, index) => ({
      ...box,
      key: `type_${index}`,
      mayContain: index + 1 < length ? [`type_${index + 1}`] : [],
    })),
  };
}

describe('tracking pack topics', () => {
  it('INV-M2-T05 TC1 accepts a valid attribute file and applies the defaults', () => {
    const parsed = attributeDefinitionsPackSchema.parse({
      attributes: [
        attribute,
        {
          ...attribute,
          code: 'attr_b',
          appliesTo: ['lot', 'handling_unit'],
          valueType: 'decimal',
          unitCode: 'KGM',
          sources: ['supplier', 'measured'],
          requiredAtReceipt: true,
        },
        {
          ...attribute,
          code: 'attr_c',
          valueType: 'enumerated',
          allowedValues: [{ value: 'v1', messageKey: 'pack.attr.c.v1' }],
        },
      ],
    });

    expect(parsed.attributes[0]).toMatchObject({
      requiredAtReceipt: false,
      isAllocationKey: false,
      isConversionFactor: false,
    });
  });

  it.each([
    ['an empty list', { attributes: [] }, 'attributes'],
    ['a repeated code', { attributes: [attribute, attribute] }, 'attributes.1.code'],
    ['no owner kind', attributesWith({ appliesTo: [] }), 'attributes.0.appliesTo'],
    [
      'a repeated owner kind',
      attributesWith({ appliesTo: ['lot', 'lot'] }),
      'attributes.0.appliesTo',
    ],
    ['an unknown value type', attributesWith({ valueType: 'blob' }), 'attributes.0.valueType'],
    ['a decimal without a unit', attributesWith({ valueType: 'decimal' }), 'attributes.0.unitCode'],
    ['a unit on a text attribute', attributesWith({ unitCode: 'KGM' }), 'attributes.0.unitCode'],
    [
      'an invented unit',
      attributesWith({ valueType: 'decimal', unitCode: 'zz_unit' }),
      'attributes.0.unitCode',
    ],
    [
      'an enumerated attribute without values',
      attributesWith({ valueType: 'enumerated' }),
      'attributes.0.allowedValues',
    ],
    [
      'allowed values on a text attribute',
      attributesWith({ allowedValues: [{ value: 'v1', messageKey: 'pack.attr.v1' }] }),
      'attributes.0.allowedValues',
    ],
    [
      'a repeated allowed value',
      attributesWith({
        valueType: 'enumerated',
        allowedValues: [
          { value: 'v1', messageKey: 'pack.attr.v1' },
          { value: 'v1', messageKey: 'pack.attr.v2' },
        ],
      }),
      'attributes.0.allowedValues',
    ],
    ['no source', attributesWith({ sources: [] }), 'attributes.0.sources'],
    ['an unknown source', attributesWith({ sources: ['guess'] }), 'attributes.0.sources.0'],
    [
      'required at receipt on a handling-unit-only attribute',
      attributesWith({ appliesTo: ['handling_unit'], requiredAtReceipt: true }),
      'attributes.0.requiredAtReceipt',
    ],
  ])('INV-M2-T05 TC1 refuses %s and names the path', (_name, input, path) => {
    expect(issuesOf(attributeDefinitionsPackSchema, input)).toContain(path);
  });

  it('INV-M2-T05 TC2 accepts a valid types file, including a type that holds no loose lines', () => {
    const parsed = handlingUnitTypesPackSchema.parse({
      types: [
        { ...box, maxContentKeys: 0, mayContain: ['type_crate'] },
        { ...box, key: 'type_crate' },
      ],
    });

    expect(parsed.types[1]).toMatchObject({ mayContain: [], requiredAttributes: [] });
  });

  it.each([
    ['an empty list', { types: [] }, 'types'],
    ['a repeated key', { types: [box, box] }, 'types.1.key'],
    ['a negative size', { types: [{ ...box, maxContentKeys: -1 }] }, 'types.0.maxContentKeys'],
    [
      'an unknown mayContain entry',
      { types: [{ ...box, mayContain: ['type_missing'] }] },
      'types.0.mayContain.0',
    ],
  ])('INV-M2-T05 TC2 refuses %s and names the path', (_name, input, path) => {
    expect(issuesOf(handlingUnitTypesPackSchema, input)).toContain(path);
  });

  it('INV-M2-T05 TC3 refuses a cycle and a chain of six types', () => {
    const cycle = {
      types: [
        { ...box, key: 'type_a', mayContain: ['type_b'] },
        { ...box, key: 'type_b', mayContain: ['type_a'] },
      ],
    };

    expect(issuesOf(handlingUnitTypesPackSchema, cycle)).toContain('types.1.mayContain.0');
    expect(issuesOf(handlingUnitTypesPackSchema, typesChain(6))).toContain('types.0.mayContain');
  });

  it('INV-M2-T05 TC3 accepts a chain of five types and a diamond', () => {
    const diamond = {
      types: [
        { ...box, key: 'type_top', mayContain: ['type_left', 'type_right'] },
        { ...box, key: 'type_left', mayContain: ['type_base'] },
        { ...box, key: 'type_right', mayContain: ['type_base'] },
        { ...box, key: 'type_base' },
      ],
    };

    expect(issuesOf(handlingUnitTypesPackSchema, typesChain(5))).toEqual([]);
    expect(issuesOf(handlingUnitTypesPackSchema, diamond)).toEqual([]);
  });

  it('INV-M2-T05 TC4 names a type that requires an undefined or lot-only attribute', () => {
    const { attributes } = attributeDefinitionsPackSchema.parse({
      attributes: [attribute, { ...attribute, code: 'attr_unit', appliesTo: ['handling_unit'] }],
    });
    const { types } = handlingUnitTypesPackSchema.parse({
      types: [{ ...box, requiredAttributes: ['attr_unit', 'attr_a', 'attr_missing'] }],
    });

    const problems = checkTrackingPack(attributes, types);

    expect(problems.map((problem) => problem.path.join('.'))).toEqual([
      'types.0.requiredAttributes.1',
      'types.0.requiredAttributes.2',
    ]);
  });

  it('INV-M2-T05c TC1 refuses a required attribute missing from the attributes a type carries', () => {
    const { attributes } = attributeDefinitionsPackSchema.parse({
      attributes: [
        {
          ...attribute,
          code: 'attr_length',
          appliesTo: ['handling_unit'],
          valueType: 'decimal',
          unitCode: 'MTR',
        },
        { ...attribute, code: 'attr_band', appliesTo: ['handling_unit'] },
      ],
    });
    const { types } = handlingUnitTypesPackSchema.parse({
      types: [
        {
          ...box,
          requiredAttributes: ['attr_length'],
          attributes: ['attr_band'],
        },
      ],
    });

    const problems = checkTrackingPack(attributes, types);

    expect(problems).toEqual([
      {
        path: ['types', 0, 'requiredAttributes', 0],
        message: 'Type "type_box" requires "attr_length", which it does not carry.',
      },
    ]);
  });

  it('INV-M2-T05c TC1 names a type that carries an unknown or lot-only attribute', () => {
    const { attributes } = attributeDefinitionsPackSchema.parse({
      attributes: [attribute, { ...attribute, code: 'attr_unit', appliesTo: ['handling_unit'] }],
    });
    const { types } = handlingUnitTypesPackSchema.parse({
      types: [{ ...box, attributes: ['attr_unit', 'attr_a', 'attr_missing'] }],
    });

    const problems = checkTrackingPack(attributes, types);

    expect(problems.map((problem) => problem.path.join('.'))).toEqual([
      'types.0.attributes.1',
      'types.0.attributes.2',
    ]);
    expect(problems[0]?.message).toContain('type_box');
    expect(problems[0]?.message).toContain('attr_a');
  });

  it('INV-M2-T05 TC5 lists every inventory pack topic by file name', () => {
    expect(Object.keys(inventoryPackTopics)).toEqual([
      'allocation-policy',
      'attribute-definitions',
      'handling-unit-types',
      'hold-reasons',
      'place-zones',
      'stock-count',
      'stock-health',
      'stock-states',
    ]);
  });
});

const perLitre = { numeratorUnit: 'KGM', denominatorUnit: 'LTR' };

function factorWith(changes: Record<string, unknown>) {
  return attributesWith({
    valueType: 'decimal',
    unitCode: 'B35',
    isConversionFactor: true,
    conversionPair: perLitre,
    ...changes,
  });
}

const packsFolder = resolve(__dirname, '../../../packs');

function shippedAttributeFiles(): string[] {
  return readdirSync(packsFolder, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('inventory/attribute-definitions.json'));
}

describe('a conversion-factor attribute', () => {
  it('#1565 TC1 accepts a flagged decimal attribute with a pair of two dimensions', () => {
    const [parsed] = attributeDefinitionsPackSchema.parse(factorWith({})).attributes;

    expect(parsed?.conversionPair).toEqual(perLitre);
  });

  it('#1565 TC2 refuses a flagged attribute with no pair and names it', () => {
    const result = attributeDefinitionsPackSchema.safeParse(
      factorWith({ conversionPair: undefined }),
    );

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['attributes', 0, 'conversionPair'],
        message: expect.stringContaining('attr_a'),
      }),
    ]);
  });

  it('#1565 TC3 refuses a pair on an unflagged attribute', () => {
    const input = factorWith({ isConversionFactor: false });

    expect(issuesOf(attributeDefinitionsPackSchema, input)).toEqual([
      'attributes.0.conversionPair',
    ]);
  });

  it.each([
    ['two units of one dimension', { numeratorUnit: 'KGM', denominatorUnit: 'GRM' }],
    ['one unit twice', { numeratorUnit: 'KGM', denominatorUnit: 'KGM' }],
    ['an unknown numerator', { numeratorUnit: 'zz_unit', denominatorUnit: 'LTR' }],
    ['an unknown denominator', { numeratorUnit: 'KGM', denominatorUnit: 'zz_unit' }],
  ])('#1565 TC4 refuses %s', (_name, conversionPair) => {
    const input = factorWith({ conversionPair });

    expect(issuesOf(attributeDefinitionsPackSchema, input)).toEqual([
      'attributes.0.conversionPair',
    ]);
  });

  it('#1565 TC5 refuses a flagged attribute that is not decimal', () => {
    const input = factorWith({ valueType: 'text', unitCode: undefined });

    expect(issuesOf(attributeDefinitionsPackSchema, input)).toEqual(['attributes.0.valueType']);
  });

  it('#1565 TC6 still parses the attribute file of every shipped pack', () => {
    const files = shippedAttributeFiles();

    expect(files.length).toBeGreaterThan(0);
    files.forEach((file) => {
      const content: unknown = JSON.parse(readFileSync(resolve(packsFolder, file), 'utf8'));

      expect({ file, issues: issuesOf(attributeDefinitionsPackSchema, content) }).toEqual({
        file,
        issues: [],
      });
    });
  });
});
