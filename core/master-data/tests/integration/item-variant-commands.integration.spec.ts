import {
  itemMasterMessages,
  itemVariantSchema,
  type ItemChange,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  createItem,
  createItemVariant,
  ItemChangeListeners,
  updateItem,
  updateItemVariant,
  type ItemChangeListener,
} from '../../index';
import { findVariant } from '../../infra/item-repository';
import {
  admin,
  ALL,
  countVariants,
  database,
  historyFor,
  otherAdmin,
  scoped,
  UNIT_OK,
  write,
} from './helpers';

describe('master-data item variant commands', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('MD-T01c TC1 creates a variant, audits it and returns the contract shape', async () => {
    const parent = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const created = await createItemVariant(write(), {
      itemId: parent.data.id,
      code: 'M8',
      label: 'M8 hex',
    });
    expect(itemVariantSchema.parse(created.data)).toMatchObject({
      itemId: parent.data.id,
      code: 'M8',
      label: 'M8 hex',
      sku: null,
      gtin: null,
      active: true,
      version: 1,
    });
    const history = await historyFor(admin(), 'item_variant', created.data.id);
    expect(history.map((entry) => entry.fieldName)).toEqual(
      expect.arrayContaining(['item_id', 'code', 'label', 'sku', 'gtin', 'active', 'write_outcome']),
    );
  });

  it('MD-T01c TC2 notifies listeners before commit and rolls back when one throws', async () => {
    const parent = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const seen: ItemChange[] = [];
    const listeners = new ItemChangeListeners();
    listeners.register(async ({ tx, change }) => {
      const inside = await findVariant(tx, change.variant?.id ?? '');
      expect(inside?.id).toBe(change.variant?.id);
      const outside = await scoped(admin(), (outer) => findVariant(outer, change.variant?.id ?? ''));
      expect(outside).toBeNull();
      seen.push(change);
    });
    const created = await createItemVariant(write(admin(), ALL, listeners), {
      itemId: parent.data.id,
      code: 'M8',
      label: 'M8 hex',
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.item.id).toBe(parent.data.id);
    expect(seen[0]?.variant).toEqual(created.data);

    const failing = new ItemChangeListeners();
    failing.register(async () => {
      throw new Error('copy failed');
    });
    await expect(
      createItemVariant(write(admin(), ALL, failing), {
        itemId: parent.data.id,
        code: 'M10',
        label: 'M10 hex',
      }),
    ).rejects.toThrow('copy failed');
    expect(await countVariants(admin())).toBe(1);
  });

  it('MD-T01c TC3 refuses a missing, other-tenant or inactive item', async () => {
    await expect(
      createItemVariant(write(), { itemId: uuidv7(), code: 'M8', label: 'Missing' }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'itemId', message: itemMasterMessages.itemNotFound }],
    });
    const foreign = await createItem(write(otherAdmin()), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await expect(
      createItemVariant(write(), {
        itemId: foreign.data.id,
        code: 'M8',
        label: 'Foreign',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'itemId', message: itemMasterMessages.itemNotFound }],
    });
    const parent = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await updateItem(write(), parent.data.id, { name: 'Bolt', active: false, version: 1 });
    await expect(
      createItemVariant(write(), {
        itemId: parent.data.id,
        code: 'M8',
        label: 'Inactive parent',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'itemId', message: itemMasterMessages.itemInactive }],
    });
  });

  it('MD-T01c TC4 refuses a repeated code or GTIN and allows the same code under another item', async () => {
    const first = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const second = await createItem(write(), {
      code: 'NUT',
      name: 'Nut',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await createItemVariant(write(), {
      itemId: first.data.id,
      code: 'M8',
      label: 'M8',
      gtin: '12345678',
    });
    await expect(
      createItemVariant(write(), {
        itemId: first.data.id,
        code: 'm8',
        label: 'Again',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'code', message: itemMasterMessages.variantCodeTaken }],
    });
    await expect(
      createItemVariant(write(), {
        itemId: second.data.id,
        code: 'M10',
        label: 'M10',
        gtin: '12345678',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'gtin', message: itemMasterMessages.variantGtinTaken }],
    });
    await createItemVariant(write(), {
      itemId: second.data.id,
      code: 'M8',
      label: 'Same code other item',
    });
  });

  it('MD-T01c TC5 updates label, SKU, GTIN and active with audit and listener', async () => {
    const parent = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const created = await createItemVariant(write(), {
      itemId: parent.data.id,
      code: 'M8',
      label: 'M8',
    });
    const seen: ItemChange[] = [];
    const listeners = new ItemChangeListeners();
    const listener: ItemChangeListener = async ({ change }) => {
      seen.push(change);
    };
    listeners.register(listener);
    const updated = await updateItemVariant(write(admin(), ALL, listeners), created.data.id, {
      label: 'M8 hex',
      sku: 'SKU-8',
      gtin: '123456789012',
      active: false,
      version: 1,
    });
    expect(updated.data).toMatchObject({
      label: 'M8 hex',
      sku: 'SKU-8',
      gtin: '123456789012',
      active: false,
      version: 2,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({ item: parent.data, variant: updated.data });
    const history = await historyFor(admin(), 'item_variant', created.data.id);
    expect(
      history.some(
        (entry) =>
          entry.fieldName === 'label' && entry.before === 'M8' && entry.after === 'M8 hex',
      ),
    ).toBe(true);
  });

  it('MD-T01c TC6 refuses a stale version, a taken GTIN and activating under an inactive item', async () => {
    const parent = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const first = await createItemVariant(write(), {
      itemId: parent.data.id,
      code: 'M8',
      label: 'M8',
      gtin: '12345678',
    });
    const second = await createItemVariant(write(), {
      itemId: parent.data.id,
      code: 'M10',
      label: 'M10',
    });
    await updateItemVariant(write(), first.data.id, {
      label: 'M8 hex',
      sku: null,
      gtin: '12345678',
      active: true,
      version: 1,
    });
    await expect(
      updateItemVariant(write(), first.data.id, {
        label: 'Stale',
        sku: null,
        gtin: '12345678',
        active: true,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    const stored = await scoped(admin(), (tx) => findVariant(tx, first.data.id));
    expect(stored).toMatchObject({ label: 'M8 hex', version: 2 });
    await expect(
      updateItemVariant(write(), second.data.id, {
        label: 'M10',
        sku: null,
        gtin: '12345678',
        active: true,
        version: 1,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'gtin', message: itemMasterMessages.variantGtinTaken }],
    });
    await updateItem(write(), parent.data.id, { name: 'Bolt', active: false, version: 1 });
    await updateItemVariant(write(), second.data.id, {
      label: 'M10',
      sku: null,
      gtin: null,
      active: false,
      version: 1,
    });
    await expect(
      updateItemVariant(write(), second.data.id, {
        label: 'M10',
        sku: null,
        gtin: null,
        active: true,
        version: 2,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'active', message: itemMasterMessages.itemInactive }],
    });
  });

  it('MD-T01c TC7 refuses create without save and update without edit', async () => {
    const parent = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await expect(
      createItemVariant(write(admin(), ['master-data.item.view']), {
        itemId: parent.data.id,
        code: 'M8',
        label: 'M8',
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    const created = await createItemVariant(write(), {
      itemId: parent.data.id,
      code: 'M8',
      label: 'M8',
    });
    await expect(
      updateItemVariant(write(admin(), ['master-data.item.view']), created.data.id, {
        label: 'X',
        sku: null,
        gtin: null,
        active: true,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });
});
