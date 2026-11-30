import { type RoundMode } from '@loomtiq/decimal';
import { QUANTITY_SCALE } from '@loomtiq/quantity';
import {
  createItemSchema,
  createItemVariantSchema,
  itemChangeSchema,
  itemFeedQuerySchema,
  itemMasterLimits,
  itemMasterMessages,
  itemRoundModes,
  itemSchema,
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
