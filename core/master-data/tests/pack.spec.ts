import { itemAttributeValueTypes, itemMasterLimits } from '@loomtiq/contracts';
import {
  attributeDefinitionsPackSchema,
  checkMasterDataPack,
  itemClassesPackSchema,
  masterDataPackTopics,
} from '../domain/pack';

const attribute = {
  code: 'attr_a',
  messageKey: 'pack.attr.a',
  appliesTo: ['item'],
  valueType: 'text',
};

const itemClass = {
  code: 'class_a',
  messageKey: 'pack.class.a',
  requiredAttributes: ['attr_a'],
};

function attributesWith(changes: Record<string, unknown>) {
  return { attributes: [{ ...attribute, ...changes }] };
}

function issuesOf(
  schema: typeof attributeDefinitionsPackSchema | typeof itemClassesPackSchema,
  input: unknown,
): string[] {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

function messagesOf(
  schema: typeof attributeDefinitionsPackSchema | typeof itemClassesPackSchema,
  input: unknown,
): string[] {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

function enumeratedWith(...values: string[]) {
  const allowedValues = values.map((value) => ({ value, messageKey: 'pack.attr.a.v1' }));
  return attributesWith({ valueType: 'enumerated', allowedValues });
}

describe('master data pack topics', () => {
  it.each([[['item']], [['variant']], [['item', 'variant']]])(
    '#1453 TC1 accepts a definition that applies to %j',
    (appliesTo) => {
      expect(issuesOf(attributeDefinitionsPackSchema, attributesWith({ appliesTo }))).toEqual([]);
    },
  );

  it.each([
    ['text', {}],
    ['decimal', { unitCode: 'KGM' }],
    ['date', {}],
    ['boolean', {}],
    ['enumerated', { allowedValues: [{ value: 'v1', messageKey: 'pack.attr.a.v1' }] }],
  ])('#1453 TC1 accepts a definition of the value type %s', (valueType, changes) => {
    const input = attributesWith({ valueType, ...changes });

    expect(attributeDefinitionsPackSchema.parse(input)).toEqual(input);
  });

  it.each([
    ['no attribute', { attributes: [] }, 'attributes'],
    ['a repeated code', { attributes: [attribute, attribute] }, 'attributes.1.code'],
    ['a code with a capital letter', attributesWith({ code: 'Attr_a' }), 'attributes.0.code'],
    ['a code that starts with "_"', attributesWith({ code: '_attr' }), 'attributes.0.code'],
    [
      'a code longer than an item contract takes',
      attributesWith({ code: 'a'.repeat(itemMasterLimits.codeLength + 1) }),
      'attributes.0.code',
    ],
    ['an undotted message key', attributesWith({ messageKey: 'word' }), 'attributes.0.messageKey'],
    ['an unknown value type', attributesWith({ valueType: 'blob' }), 'attributes.0.valueType'],
    ['a decimal without a unit', attributesWith({ valueType: 'decimal' }), 'attributes.0.unitCode'],
    ['a unit on a text value', attributesWith({ unitCode: 'KGM' }), 'attributes.0.unitCode'],
    [
      'an unknown unit',
      attributesWith({ valueType: 'decimal', unitCode: 'zz_unit' }),
      'attributes.0.unitCode',
    ],
    [
      'an enumerated value without allowed values',
      attributesWith({ valueType: 'enumerated' }),
      'attributes.0.allowedValues',
    ],
    [
      'allowed values on a text value',
      attributesWith({ allowedValues: [{ value: 'v1', messageKey: 'pack.attr.a.v1' }] }),
      'attributes.0.allowedValues',
    ],
    [
      'a repeated allowed value',
      attributesWith({
        valueType: 'enumerated',
        allowedValues: [
          { value: 'v1', messageKey: 'pack.attr.a.v1' },
          { value: 'v1', messageKey: 'pack.attr.a.v2' },
        ],
      }),
      'attributes.0.allowedValues',
    ],
  ])('#1453 TC2 refuses %s and names the path', (_name, input, path) => {
    expect(issuesOf(attributeDefinitionsPackSchema, input)).toContain(path);
  });

  it.each([
    ['a lot', ['lot'], 'attributes.0.appliesTo.0'],
    ['a handling unit', ['item', 'handling_unit'], 'attributes.0.appliesTo.1'],
    ['nothing', [], 'attributes.0.appliesTo'],
    ['one subject twice', ['item', 'item'], 'attributes.0.appliesTo'],
  ])('#1453 TC3 refuses a definition that applies to %s', (_name, appliesTo, path) => {
    expect(issuesOf(attributeDefinitionsPackSchema, attributesWith({ appliesTo }))).toContain(path);
  });

  it('#1453 TC4 accepts classes, and one that names no attribute requires none', () => {
    const { requiredAttributes: _none, ...classWithoutRequirement } = itemClass;

    expect(
      itemClassesPackSchema.parse({
        classes: [itemClass, { ...classWithoutRequirement, code: 'class_b' }],
      }),
    ).toEqual({
      classes: [itemClass, { ...itemClass, code: 'class_b', requiredAttributes: [] }],
    });
  });

  it('#1453 TC4 refuses a repeated class code and names the path', () => {
    expect(issuesOf(itemClassesPackSchema, { classes: [itemClass, itemClass] })).toContain(
      'classes.1.code',
    );
  });

  it('#1453 TC4 refuses a class that requires one attribute twice', () => {
    expect(
      issuesOf(itemClassesPackSchema, {
        classes: [{ ...itemClass, requiredAttributes: ['attr_a', 'attr_a'] }],
      }),
    ).toContain('classes.0.requiredAttributes');
  });

  it('#1453 TC5 names the class and the attribute it requires that nobody defines', () => {
    const { attributes } = attributeDefinitionsPackSchema.parse(attributesWith({}));
    const { classes } = itemClassesPackSchema.parse({
      classes: [{ ...itemClass, requiredAttributes: ['attr_a', 'attr_x'] }],
    });

    expect(checkMasterDataPack({ attributes, classes })).toEqual([
      {
        path: ['classes', 0, 'requiredAttributes', 1],
        message: 'Class "class_a" requires "attr_x", which is not defined.',
      },
    ]);
  });

  it.each([
    ['Applies to', 'item', attributesWith({ appliesTo: ['item', 'item', 'variant'] })],
    ['Allowed values', 'v1', enumeratedWith('v1', 'v2', 'v1')],
  ])('#1709 TC1 names the value that %s repeats', (list, repeated, input) => {
    expect(messagesOf(attributeDefinitionsPackSchema, input)).toEqual([
      `${list} lists "${repeated}" more than once.`,
    ]);
  });

  it('#1709 TC1 names each attribute that a class requires more than once', () => {
    const requiredAttributes = ['attr_a', 'attr_b', 'attr_a', 'attr_b', 'attr_c'];

    expect(
      messagesOf(itemClassesPackSchema, { classes: [{ ...itemClass, requiredAttributes }] }),
    ).toEqual(['Required attributes lists "attr_a", "attr_b" more than once.']);
  });

  it.each(itemAttributeValueTypes)('#1709 TC2 accepts the contract value type %s', (valueType) => {
    const changesByType: Record<typeof valueType, Record<string, unknown>> = {
      text: {},
      decimal: { unitCode: 'KGM' },
      date: {},
      boolean: {},
      enumerated: { allowedValues: [{ value: 'v1', messageKey: 'pack.attr.a.v1' }] },
    };
    const input = attributesWith({ valueType, ...changesByType[valueType] });

    expect(issuesOf(attributeDefinitionsPackSchema, input)).toEqual([]);
  });

  it.each([' v1', 'v1 '])(
    '#1709 TC3 refuses the allowed value "%s", which no saved value matches',
    (value) => {
      expect(messagesOf(attributeDefinitionsPackSchema, enumeratedWith(value))).toEqual([
        `Allowed value "${value}" starts or ends with a space.`,
      ]);
    },
  );

  it('#1709 TC3 refuses an allowed value longer than a saved value can be', () => {
    const longest = '😀'.repeat(itemMasterLimits.attributeTextLength);

    expect(messagesOf(attributeDefinitionsPackSchema, enumeratedWith(longest))).toEqual([]);
    expect(messagesOf(attributeDefinitionsPackSchema, enumeratedWith(`${longest}v`))).toEqual([
      `The allowed value of "pack.attr.a.v1" is longer than ${itemMasterLimits.attributeTextLength} characters.`,
    ]);
  });

  it('#1453 TC6 lists exactly the two topics master data owns', () => {
    expect(Object.keys(masterDataPackTopics)).toEqual(['attribute-definitions', 'item-classes']);
  });
});
