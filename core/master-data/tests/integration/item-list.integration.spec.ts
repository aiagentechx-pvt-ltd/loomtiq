import { eq } from 'drizzle-orm';
import type { AttributeInput } from '@loomtiq/contracts';
import { countingDatabase, type SeededUser } from '@loomtiq/testing';
import {
  createItem,
  createItemVariant,
  updateItem,
  updateItemVariant,
  type ItemDefinitionTopics,
} from '../../index';
import { readItemDetail, readItemList, type ItemReader } from '../../application/item-list';
import { itemVariant } from '../../infra/schema';
import { definition, itemClass, newItem, sent } from './attribute-fixtures';
import { admin, branchUser, database, otherAdmin, reader, scoped, write } from './helpers';

const definitions: ItemDefinitionTopics = {
  attributes: [
    definition({ code: 'attr_item' }),
    definition({ code: 'attr_variant', appliesTo: ['variant'] }),
    definition({ code: 'attr_both', appliesTo: ['item', 'variant'] }),
  ],
  classes: ['class_a', 'class_b', 'class_c', 'class_d', 'class_e'].map((code) => itemClass(code)),
};
/** The same pack after a release in which the classes require attributes that saved items lack. */
const stricterDefinitions: ItemDefinitionTopics = {
  ...definitions,
  classes: [
    itemClass('class_a', 'attr_item'),
    itemClass('class_b', 'attr_variant'),
    itemClass('class_c', 'attr_both'),
    itemClass('class_d', 'attr_item', 'attr_both'),
    itemClass('class_e'),
  ],
};

function itemReader(user?: SeededUser, packDefinitions = stricterDefinitions): ItemReader {
  return { ...reader(user), definitions: packDefinitions };
}

interface ItemToSave {
  code: string;
  name?: string;
  itemClass?: string | null;
  attributes?: AttributeInput[];
}

async function saveItem(item: ItemToSave): Promise<string> {
  const created = await createItem({ ...write(), definitions }, { ...newItem, ...item });
  return created.data.id;
}

async function saveVariant(itemId: string, code: string, attributes: AttributeInput[] = []) {
  const variant = { itemId, code, label: code, attributes };
  return (await createItemVariant({ ...write(), definitions }, variant)).data.id;
}

async function deactivate(itemId: string): Promise<void> {
  await updateItem(write(), itemId, { name: 'Item', active: false, version: 1 });
}

async function codesListed(query: object): Promise<string[]> {
  return (await readItemList(itemReader(), query)).rows.map((row) => row.code);
}

describe('item list and detail', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1462 TC2 pages the active items by code, ignoring case, without a repeat or a gap', async () => {
    for (const code of ['b-2', 'A-1', 'C-3', 'a-4', 'B-5']) {
      await saveItem({ code });
    }
    await deactivate(await saveItem({ code: 'A-0' }));

    const first = await readItemList(itemReader(), { pageSize: '2' });
    const second = await readItemList(itemReader(), {
      pageSize: '2',
      afterCode: first.nextAfterCode,
    });
    const third = await readItemList(itemReader(), {
      pageSize: '2',
      afterCode: second.nextAfterCode,
    });

    expect([first, second, third].map((page) => page.rows.map((row) => row.code))).toEqual([
      ['A-1', 'a-4'],
      ['b-2', 'B-5'],
      ['C-3'],
    ]);
    expect(third.nextAfterCode).toBeNull();
    expect(await codesListed({ status: 'all' })).toContain('A-0');
    expect(await codesListed({ status: 'inactive' })).toEqual(['A-0']);
  });

  it('#1462 TC2 ends at a last page that is exactly full', async () => {
    await saveItem({ code: 'A-1' });
    await saveItem({ code: 'A-2' });

    expect((await readItemList(itemReader(), { pageSize: '2' })).nextAfterCode).toBeNull();
  });

  it('#1462 TC3 searches code and name, and counts the matches of each status', async () => {
    await saveItem({ code: 'AB-1', name: 'One' });
    await saveItem({ code: 'X-1', name: 'Slab' });
    await deactivate(await saveItem({ code: 'CAB-2', name: 'Two' }));
    await saveItem({ code: 'X-2', name: 'Three' });

    const page = await readItemList(itemReader(), { search: 'ab' });

    expect(page.rows.map((row) => row.code)).toEqual(['AB-1', 'X-1']);
    expect(page.counts).toEqual({ active: 2, inactive: 1 });
  });

  it('#1462 TC3 takes % and _ in a search as they are, and filters by class', async () => {
    await saveItem({ code: 'X-1', name: '5% mix', itemClass: 'class_a' });
    await saveItem({ code: 'X-2', name: '50 mix' });

    expect(await codesListed({ search: '5%' })).toEqual(['X-1']);
    expect(await codesListed({ search: 'x_1' })).toEqual([]);
    expect(await codesListed({ itemClass: 'class_a' })).toEqual(['X-1']);
  });

  it('#1462 TC4 lists exactly the items that the required check finds incomplete', async () => {
    const value = (code: string) => sent(code, 'x');
    await saveItem({ code: 'A-LACKS', itemClass: 'class_a' });
    await saveItem({ code: 'A-HAS', itemClass: 'class_a', attributes: [value('attr_item')] });
    const cleared = await saveItem({
      code: 'A-CLEARED',
      itemClass: 'class_a',
      attributes: [value('attr_item')],
    });
    await updateItem({ ...write(), definitions }, cleared, {
      name: 'Item',
      active: true,
      version: 1,
      attributes: [sent('attr_item', null)],
    });
    await saveItem({ code: 'B-NO-VARIANT', itemClass: 'class_b' });
    const oneLacks = await saveItem({ code: 'B-ONE-LACKS', itemClass: 'class_b' });
    await saveVariant(oneLacks, 'S', [value('attr_variant')]);
    await saveVariant(oneLacks, 'M');
    await saveVariant(oneLacks, 'L');
    const inactiveLacks = await saveItem({ code: 'B-INACTIVE-LACKS', itemClass: 'class_b' });
    const inactiveId = await saveVariant(inactiveLacks, 'S');
    await scoped(admin(), (tx) =>
      tx.update(itemVariant).set({ active: false }).where(eq(itemVariant.id, inactiveId)),
    );
    await saveItem({ code: 'C-LACKS', itemClass: 'class_c' });
    await saveItem({ code: 'C-ITEM-HAS', itemClass: 'class_c', attributes: [value('attr_both')] });
    await saveVariant(await saveItem({ code: 'C-VARIANT-HAS', itemClass: 'class_c' }), 'S', [
      value('attr_both'),
    ]);
    await saveVariant(await saveItem({ code: 'C-VARIANT-LACKS', itemClass: 'class_c' }), 'S');
    const variantCleared = await saveItem({ code: 'C-VARIANT-CLEARED', itemClass: 'class_c' });
    const clearedId = await saveVariant(variantCleared, 'S', [value('attr_both')]);
    await updateItemVariant({ ...write(), definitions }, clearedId, {
      ...{ label: 'S', sku: null, gtin: null, active: true, version: 1 },
      attributes: [sent('attr_both', null)],
    });
    await saveItem({
      code: 'D-LACKS-ONE',
      itemClass: 'class_d',
      attributes: [value('attr_item')],
    });
    await saveItem({ code: 'E-REQUIRES-NOTHING', itemClass: 'class_e' });
    await saveItem({ code: 'UNCLASSIFIED' });

    const all = await readItemList(itemReader(), {});
    const incomplete = await readItemList(itemReader(), { incomplete: 'true' });

    expect(incomplete.rows).toEqual(all.rows.filter((row) => row.missingAttributes.length > 0));
    expect(incomplete.rows.map(({ code, missingAttributes }) => [code, missingAttributes])).toEqual(
      [
        ['A-CLEARED', ['attr_item']],
        ['A-LACKS', ['attr_item']],
        ['B-ONE-LACKS', ['attr_variant']],
        ['C-LACKS', ['attr_both']],
        ['C-VARIANT-CLEARED', ['attr_both']],
        ['C-VARIANT-LACKS', ['attr_both']],
        ['D-LACKS-ONE', ['attr_both']],
      ],
    );
    expect(incomplete.counts).toEqual(all.counts);
  });

  it('#1462 TC4 lists 50 items with the statements of 3, each with its class and values', async () => {
    for (let index = 0; index < 50; index += 1) {
      const code = `ITEM-${String(index).padStart(2, '0')}`;
      await saveItem({ code, itemClass: 'class_c', attributes: [sent('attr_item', code)] });
    }
    const counting = countingDatabase(database.appUrl, 1);
    try {
      const statementsFor = async (query: object) => {
        counting.reset();
        const page = await readItemList({ ...itemReader(), db: counting.db }, query);
        return { rows: page.rows, statements: counting.statements() };
      };
      const small = await statementsFor({ pageSize: '3', incomplete: 'true' });
      const large = await statementsFor({ pageSize: '50', incomplete: 'true' });

      expect(large.rows).toHaveLength(50);
      expect(large.statements).toBe(small.statements);
      expect(small.rows[0]).toMatchObject({
        itemClass: 'class_c',
        attributes: [{ code: 'attr_item', value: 'ITEM-00', from: 'item' }],
        missingAttributes: ['attr_both'],
      });
    } finally {
      await counting.end();
    }
  });

  it('#1462 TC5 refuses a user who is not corporate', async () => {
    const itemId = await saveItem({ code: 'A-1' });

    await expect(readItemList(itemReader(branchUser()), {})).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(readItemDetail(itemReader(branchUser()), itemId)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });

  it("#1462 TC6 answers not found for another tenant's item and for an id that is none", async () => {
    const itemId = await saveItem({ code: 'A-1', attributes: [sent('attr_item', 'x')] });

    expect(await readItemDetail(itemReader(), itemId)).toMatchObject({
      code: 'A-1',
      attributes: [{ code: 'attr_item', value: 'x' }],
    });
    await expect(readItemDetail(itemReader(otherAdmin()), itemId)).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(readItemDetail(itemReader(), 'no-id')).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    expect((await readItemList(itemReader(otherAdmin()), {})).rows).toEqual([]);
  });

  it('#1462 TC8 treats an item as complete when the pack no longer lists its class', async () => {
    await saveItem({ code: 'A-1', itemClass: 'class_a' });
    const withoutClasses = { ...definitions, classes: [] };

    const page = await readItemList(itemReader(admin(), withoutClasses), {});
    const incomplete = await readItemList(itemReader(admin(), withoutClasses), {
      incomplete: 'true',
    });

    expect(page.rows).toMatchObject([{ itemClass: 'class_a', missingAttributes: [] }]);
    expect(incomplete.rows).toEqual([]);
  });
});
