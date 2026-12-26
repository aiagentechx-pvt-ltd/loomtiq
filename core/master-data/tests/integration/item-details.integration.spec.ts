import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { masterPartyLimits, type AttributeInput } from '@loomtiq/contracts';
import { countingDatabase } from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import {
  createItem,
  createItemVariant,
  readItemDetails,
  readVariantDetails,
  readVariantsByIds,
  updateItem,
  updateItemVariant,
  type ItemDefinitionTopics,
} from '../../index';
import { definition, itemClass, newItem, sent } from './attribute-fixtures';
import { admin, database, otherAdmin, scoped, write } from './helpers';

const definitions: ItemDefinitionTopics = {
  attributes: [
    definition({ code: 'attr_item' }),
    definition({ code: 'attr_variant', appliesTo: ['variant'] }),
    definition({ code: 'attr_both', appliesTo: ['item', 'variant'] }),
  ],
  classes: [itemClass('class_a')],
};
const MORE_IDS_THAN_ALLOWED = Array.from({ length: masterPartyLimits.lookupIdsMax + 1 }, () =>
  uuidv7(),
);

function writeWithDefinitions() {
  return { ...write(), definitions };
}

async function savedItem(code: string, attributes: AttributeInput[]): Promise<string> {
  const item = { ...newItem, code, itemClass: 'class_a', attributes };
  return (await createItem(writeWithDefinitions(), item)).data.id;
}

async function savedVariant(itemId: string, attributes: AttributeInput[]): Promise<string> {
  const variant = { itemId, code: 'S', label: 'Small', attributes };
  return (await createItemVariant(writeWithDefinitions(), variant)).data.id;
}

async function statementsOf(read: (tx: AppDatabase) => Promise<unknown>): Promise<number> {
  const counting = countingDatabase(database.appUrl, 1);
  const { tenantId, id: userId, assignment } = admin();
  try {
    return await withScopedTransaction(
      counting.db,
      { tenantId, userId, assignment },
      database.resolver,
      async (tx) => {
        counting.reset();
        await read(tx);
        return counting.statements();
      },
    );
  } finally {
    await counting.end();
  }
}

describe('item and variant details', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1461 TC1 reads an item with its class and current values, without a cleared one', async () => {
    const id = await savedItem('ITEM-1', [sent('attr_item', 'x'), sent('attr_both', 'y')]);
    await updateItem(writeWithDefinitions(), id, {
      name: 'Item one',
      active: true,
      version: 1,
      attributes: [sent('attr_item', null)],
    });

    const details = await scoped(admin(), (tx) => readItemDetails(tx, [id]));

    expect(details).toMatchObject([
      { id, itemClass: 'class_a', attributes: [{ code: 'attr_both', value: 'y', from: 'item' }] },
    ]);
    expect(details[0]?.attributes).toHaveLength(1);
  });

  it.each([3, 40])(
    '#1461 TC2 reads %i items, or their variants, in two statements',
    async (count) => {
      const itemIds: string[] = [];
      for (let index = 0; index < count; index += 1) {
        itemIds.push(await savedItem(`ITEM-${index}`, [sent('attr_item', 'x')]));
      }

      expect(await statementsOf((tx) => readItemDetails(tx, itemIds))).toBe(2);
      expect(await statementsOf((tx) => readVariantDetails(tx, itemIds, definitions))).toBe(2);
    },
  );

  it("#1461 TC3 reads a variant with its own value, or its item's where it has none", async () => {
    const itemId = await savedItem('ITEM-1', [sent('attr_item', 'x'), sent('attr_both', 'shared')]);
    await savedVariant(itemId, [sent('attr_variant', 'z')]);

    const [variant] = await scoped(admin(), (tx) => readVariantDetails(tx, [itemId], definitions));

    expect(variant?.attributes).toMatchObject([
      { code: 'attr_both', value: 'shared', from: 'item' },
      { code: 'attr_variant', value: 'z', from: 'variant' },
    ]);
  });

  it("#1461 TC4 reads the item's value after the variant's own was cleared", async () => {
    const itemId = await savedItem('ITEM-1', [sent('attr_both', 'shared')]);
    const variantId = await savedVariant(itemId, [sent('attr_both', 'own')]);
    const readValues = async () => {
      const variants = await scoped(admin(), (tx) => readVariantDetails(tx, [itemId], definitions));
      return variants.flatMap((variant) => variant.attributes);
    };
    const before = await readValues();

    await updateItemVariant(writeWithDefinitions(), variantId, {
      label: 'Small',
      sku: null,
      gtin: null,
      active: true,
      version: 1,
      attributes: [sent('attr_both', null)],
    });

    expect(before).toMatchObject([{ value: 'own', from: 'variant' }]);
    expect(await readValues()).toMatchObject([{ value: 'shared', from: 'item' }]);
  });

  it('#1461 TC6 refuses more ids than the limit, and leaves unknown ids out', async () => {
    const itemId = await savedItem('ITEM-1', []);
    const tooMany = { code: 'WRITE-001', fields: [{ field: 'ids' }] };

    await scoped(admin(), async (tx) => {
      await expect(readItemDetails(tx, MORE_IDS_THAN_ALLOWED)).rejects.toMatchObject(tooMany);
      await expect(
        readVariantDetails(tx, MORE_IDS_THAN_ALLOWED, definitions),
      ).rejects.toMatchObject(tooMany);
      expect((await readItemDetails(tx, [itemId, uuidv7()])).map(({ id }) => id)).toEqual([itemId]);
      expect(await readItemDetails(tx, [])).toEqual([]);
      expect(await readVariantDetails(tx, [], definitions)).toEqual([]);
    });
  });

  it('#1950 TC1 reads variants of two items by their own ids in one statement, active or not', async () => {
    const [firstItemId, secondItemId] = [
      await savedItem('ITEM-1', []),
      await savedItem('ITEM-2', []),
    ];
    const activeId = await savedVariant(firstItemId, []);
    const inactiveId = await savedVariant(secondItemId, []);
    const change = { label: 'Small', sku: null, gtin: null, active: false, version: 1 };
    await updateItemVariant(writeWithDefinitions(), inactiveId, change);
    const ids = [activeId, inactiveId];

    const variants = await scoped(admin(), (tx) => readVariantsByIds(tx, ids));

    expect(variants).toHaveLength(2);
    expect(variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: activeId,
          itemId: firstItemId,
          code: 'S',
          label: 'Small',
          active: true,
        }),
        expect.objectContaining({ id: inactiveId, itemId: secondItemId, active: false }),
      ]),
    );
    expect(await statementsOf((tx) => readVariantsByIds(tx, ids))).toBe(1);
  });

  it('#1950 TC2 leaves out an unknown variant, and one of another tenant', async () => {
    const variantId = await savedVariant(await savedItem('ITEM-1', []), []);

    expect(await scoped(admin(), (tx) => readVariantsByIds(tx, [uuidv7()]))).toEqual([]);
    expect(await scoped(otherAdmin(), (tx) => readVariantsByIds(tx, [variantId]))).toEqual([]);
  });

  it('#1950 TC3 refuses more variant ids than the limit, and asks nothing for none', async () => {
    await scoped(admin(), async (tx) => {
      await expect(readVariantsByIds(tx, MORE_IDS_THAN_ALLOWED)).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'ids' }],
      });
    });
    expect(await statementsOf((tx) => readVariantsByIds(tx, []))).toBe(0);
  });
});
