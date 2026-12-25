import { type RoundMode } from '@loomtiq/decimal';
import { QUANTITY_SCALE } from '@loomtiq/quantity';
import {
  attributeInputSchema,
  attributeValueSchema,
  createItemSchema,
  createItemVariantSchema,
  itemAttributeValueTypes,
  itemChangeSchema,
  itemDetailSchema,
  itemFeedQuerySchema,
  itemMasterLimits,
  itemMasterMessages,
  itemRoundModes,
  itemSchema,
  itemVariantDetailSchema,
  itemVariantSchema,
  updateItemSchema,
  updateItemVariantSchema,
} from '../src/item-master';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const userId = '0199b2a0-7c31-7abc-8def-000000000011';
const at = '2026-11-30T12:00:00.000Z';

const item = {
  id,
  code: 'FAB-001',
  name: 'Cotton poplin',
  baseUnitId: id,
  baseDecimals: 2,
  roundMode: 'half-up' as const,
  itemClass: null,
  active: true,
  version: 1,
  createdAt: at,
  createdBy: userId,
  updatedAt: at,
  updatedBy: userId,
};

const variant = {
  id,
  itemId: id,
  code: 'S',
  label: 'Small',
  sku: null,
  gtin: null,
  active: true,
  version: 1,
  createdAt: at,
  createdBy: userId,
  updatedAt: at,
  updatedBy: userId,
};

function fieldOf(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  if (result.success || result.error === undefined) {
    return undefined;
  }
  return result.error.issues[0]?.path[0];
}

describe('item master contract', () => {
  it('MD-T00 TC1 accepts a good create item body and names the field when one is bad', () => {
    expect(
      createItemSchema.parse({
        code: 'FAB-001',
        name: 'Cotton poplin',
        baseUnitId: id,
        baseDecimals: 2,
      }),
    ).toMatchObject({ roundMode: 'half-up' });

    expect(fieldOf(createItemSchema.safeParse({
      code: '',
      name: 'Cotton poplin',
      baseUnitId: id,
      baseDecimals: 2,
    }))).toBe('code');
    expect(fieldOf(createItemSchema.safeParse({
      code: 'FAB 001',
      name: 'Cotton poplin',
      baseUnitId: id,
      baseDecimals: 2,
    }))).toBe('code');
    expect(fieldOf(createItemSchema.safeParse({
      code: 'A'.repeat(41),
      name: 'Cotton poplin',
      baseUnitId: id,
      baseDecimals: 2,
    }))).toBe('code');
    expect(fieldOf(createItemSchema.safeParse({
      code: 'FAB-001',
      name: '   ',
      baseUnitId: id,
      baseDecimals: 2,
    }))).toBe('name');
    expect(fieldOf(createItemSchema.safeParse({
      code: 'FAB-001',
      name: 'Cotton poplin',
      baseUnitId: id,
      baseDecimals: 7,
    }))).toBe('baseDecimals');
    expect(fieldOf(createItemSchema.safeParse({
      code: 'FAB-001',
      name: 'Cotton poplin',
      baseUnitId: id,
      baseDecimals: -1,
    }))).toBe('baseDecimals');
    expect(fieldOf(createItemSchema.safeParse({
      code: 'FAB-001',
      name: 'Cotton poplin',
      baseUnitId: id,
      baseDecimals: 2.5,
    }))).toBe('baseDecimals');
    expect(fieldOf(createItemSchema.safeParse({
      code: 'FAB-001',
      name: 'Cotton poplin',
      baseUnitId: 'not-a-uuid',
      baseDecimals: 2,
    }))).toBe('baseUnitId');
  });

  it('MD-T00 TC2 defaults variant sku and gtin to null and checks GTIN and SKU length', () => {
    expect(
      createItemVariantSchema.parse({ itemId: id, code: 'S', label: 'Small' }),
    ).toMatchObject({ sku: null, gtin: null });

    expect(createItemVariantSchema.safeParse({
      itemId: id,
      code: 'S',
      label: 'Small',
      gtin: '123456789',
    }).success).toBe(false);
    expect(createItemVariantSchema.safeParse({
      itemId: id,
      code: 'S',
      label: 'Small',
      gtin: '12345678',
    }).success).toBe(true);
    expect(createItemVariantSchema.safeParse({
      itemId: id,
      code: 'S',
      label: 'Small',
      gtin: '123456789012',
    }).success).toBe(true);
    expect(createItemVariantSchema.safeParse({
      itemId: id,
      code: 'S',
      label: 'Small',
      gtin: '12345678901234',
    }).success).toBe(true);
    expect(createItemVariantSchema.safeParse({
      itemId: id,
      code: 'S',
      label: 'Small',
      sku: 'A'.repeat(41),
    }).success).toBe(false);
  });

  it('MD-T00 TC3 needs name, active and version on an item update and drops locked fields', () => {
    const parsed = updateItemSchema.parse({
      name: 'Cotton poplin',
      active: true,
      version: 1,
      baseUnitId: id,
    });
    expect(parsed).toEqual({ name: 'Cotton poplin', active: true, version: 1 });
    expect('baseUnitId' in parsed).toBe(false);
    expect(updateItemSchema.safeParse({ name: 'Cotton poplin', active: true, version: 0 }).success).toBe(
      false,
    );
  });

  it('MD-T00 TC4 accepts null sku and gtin on a variant update', () => {
    expect(
      updateItemVariantSchema.parse({
        label: 'Small',
        sku: null,
        gtin: null,
        active: true,
        version: 1,
      }),
    ).toMatchObject({ sku: null, gtin: null });
  });

  it('MD-T00 TC5 carries the item on a change and rejects a change with no item', () => {
    expect(itemSchema.parse(item).code).toBe('FAB-001');
    expect(itemVariantSchema.parse(variant).code).toBe('S');
    expect(itemChangeSchema.parse({ item, variant: null })).toEqual({ item, variant: null });
    expect(itemChangeSchema.parse({ item, variant })).toEqual({ item, variant });
    expect(itemChangeSchema.safeParse({ variant: null }).success).toBe(false);
  });

  it('MD-T00 TC6 defaults the feed page size to 200 and rejects 501 and 0', () => {
    expect(itemFeedQuerySchema.parse({})).toEqual({ pageSize: 200 });
    expect(itemFeedQuerySchema.safeParse({ pageSize: 501 }).success).toBe(false);
    expect(itemFeedQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false);
    expect(itemFeedQuerySchema.parse({ afterId: id }).afterId).toBe(id);
  });

  it('MD-T00 TC7 keeps baseDecimalsMax and round modes aligned with the platform', () => {
    expect(itemMasterLimits.baseDecimalsMax).toBe(QUANTITY_SCALE);
    const modes = itemRoundModes satisfies readonly RoundMode[];
    expect([...modes]).toEqual(['half-up', 'half-even']);
    expect(itemMasterMessages.baseDecimals).toContain(String(itemMasterLimits.baseDecimalsMax));
  });
});

describe('item class and attributes (ADR-0036)', () => {
  const newItem = { code: 'ITEM-1', name: 'Item one', baseUnitId: id, baseDecimals: 2 };
  const textInput = { code: 'attr_a', value: 'x', unit: null };
  const textValue = { code: 'attr_a', valueType: 'text', value: 'x', unit: null, from: 'item' };
  const decimalValue = { ...textValue, valueType: 'decimal', value: '1.250', unit: 'KGM' };

  it('#1450 TC1 reads an item with a class or with none, and refuses one that does not say', () => {
    const { itemClass: _unstated, ...itemWithoutClass } = item;

    expect(itemSchema.parse({ ...item, itemClass: 'class_a' }).itemClass).toBe('class_a');
    expect(itemSchema.parse({ ...item, itemClass: null }).itemClass).toBeNull();
    expect(fieldOf(itemSchema.safeParse(itemWithoutClass))).toBe('itemClass');
  });

  it('#1450 TC2 leaves the class and the attributes absent when an older client sends neither', () => {
    const update = { name: 'Item one', active: true, version: 1 };
    const newVariant = { itemId: id, code: 'S', label: 'Small' };
    const variantUpdate = { label: 'Small', sku: null, gtin: null, active: true, version: 1 };

    expect(createItemSchema.parse(newItem)).toEqual({ ...newItem, roundMode: 'half-up' });
    expect(updateItemSchema.parse(update)).toEqual(update);
    expect(createItemVariantSchema.parse(newVariant)).toEqual({
      ...newVariant,
      sku: null,
      gtin: null,
    });
    expect(updateItemVariantSchema.parse(variantUpdate)).toEqual(variantUpdate);
  });

  it('#1450 TC2 keeps a class that an update removes apart from one it leaves alone', () => {
    const update = { name: 'Item one', active: true, version: 1, itemClass: null };

    expect(updateItemSchema.parse(update)).toEqual(update);
  });

  it.each([
    ['text', textInput],
    ['a boolean', { ...textInput, value: true }],
    ['a date', { ...textInput, value: '2026-12-25' }],
    ['a decimal with its unit', { ...textInput, value: '1.250', unit: 'KGM' }],
    ['a decimal below zero', { ...textInput, value: '-18', unit: 'CEL' }],
    ['a cleared value', { ...textInput, value: null }],
    ['a reason', { ...textInput, reason: 'Supplier sheet corrected' }],
  ])('#1450 TC3 accepts %s', (_name, input) => {
    expect(attributeInputSchema.parse(input)).toEqual(input);
    expect(createItemSchema.parse({ ...newItem, attributes: [input] }).attributes).toEqual([input]);
  });

  it.each([
    ['a JavaScript number', { ...textInput, value: 1.25, unit: 'KGM' }, 'value'],
    ['words with a unit', { ...textInput, value: 'heavy', unit: 'KGM' }, 'value'],
    ['a boolean with a unit', { ...textInput, value: true, unit: 'KGM' }, 'value'],
    ['an empty text', { ...textInput, value: '' }, 'value'],
    ['a text of spaces only', { ...textInput, value: '   ' }, 'value'],
    ['a text of 1001 characters', { ...textInput, value: 'x'.repeat(1001) }, 'value'],
    ['a text with a NUL character', { ...textInput, value: 'x\u0000' }, 'value'],
    ['a reason with a NUL character', { ...textInput, reason: 'r\u0000' }, 'reason'],
    ['a reason of spaces only', { ...textInput, reason: '   ' }, 'reason'],
    ['a reason of 201 characters', { ...textInput, reason: 'r'.repeat(201) }, 'reason'],
  ])('#1450 TC3 refuses %s and names the field', (_name, input, field) => {
    expect(fieldOf(attributeInputSchema.safeParse(input))).toBe(field);
  });

  it('#1450 TC3 refuses a save that lists one attribute twice', () => {
    expect(
      fieldOf(createItemSchema.safeParse({ ...newItem, attributes: [textInput, textInput] })),
    ).toBe('attributes');
  });

  it('#1450 TC3 refuses a save with more attributes than the limit', () => {
    const attributes = Array.from({ length: itemMasterLimits.attributesMax + 1 }, (_, index) => ({
      ...textInput,
      code: `attr_${index}`,
    }));

    expect(fieldOf(createItemSchema.safeParse({ ...newItem, attributes }))).toBe('attributes');
  });

  it("#1450 TC4 reads an item's values, and a variant's that are its own or its item's", () => {
    const attributes = [decimalValue, { ...textValue, code: 'attr_b', from: 'variant' }];

    expect(itemDetailSchema.parse({ ...item, attributes: [decimalValue] })).toEqual({
      ...item,
      attributes: [decimalValue],
    });
    expect(itemVariantDetailSchema.parse({ ...variant, attributes })).toEqual({
      ...variant,
      attributes,
    });
  });

  it.each(itemAttributeValueTypes)('#1450 TC4 reads a value of the type %s', (valueType) => {
    const sampleByType: Record<typeof valueType, { value: string | boolean; unit: string | null }> =
      {
        text: { value: 'x', unit: null },
        decimal: { value: '-1.250', unit: 'KGM' },
        date: { value: '2026-12-25', unit: null },
        boolean: { value: false, unit: null },
        enumerated: { value: 'v1', unit: null },
      };
    const attribute = { ...textValue, valueType, ...sampleByType[valueType] };

    expect(attributeValueSchema.parse(attribute)).toEqual(attribute);
  });

  it.each([
    ['another source', { ...textValue, from: 'lot' }, 'from'],
    ['a cleared value', { ...textValue, value: null }, 'value'],
    ['a decimal as a JavaScript number', { ...decimalValue, value: 1.25 }, 'value'],
    ['a decimal without a unit', { ...decimalValue, unit: null }, 'unit'],
    ['a unit on a text', { ...textValue, unit: 'KGM' }, 'unit'],
  ])('#1450 TC4 refuses to read %s and names the field', (_name, attribute, field) => {
    expect(fieldOf(attributeValueSchema.safeParse(attribute))).toBe(field);
  });
});
