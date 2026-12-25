import type { AttributeInput } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { createItem, updateItem, type ItemDefinitionTopics } from '../../index';
import { insertVariant } from '../../infra/item-repository';
import { attributeValue } from '../../infra/schema';
import { definition, newItem, refusedFields, sent } from './attribute-fixtures';
import { admin, countItems, database, historyFor, scoped, write } from './helpers';

function itemClass(code: string, ...requiredAttributes: string[]) {
  return { code, messageKey: `pack.sample.${code}`, requiredAttributes };
}

const definitions: ItemDefinitionTopics = {
  attributes: [
    definition({ code: 'attr_a' }),
    definition({ code: 'attr_b' }),
    definition({ code: 'attr_variant', appliesTo: ['variant'] }),
  ],
  classes: [
    itemClass('class_a', 'attr_a', 'attr_b'),
    itemClass('class_b'),
    itemClass('class_c', 'attr_variant'),
  ],
};
/** The same pack after a release that made `class_b` require an attribute. */
const stricterDefinitions = { ...definitions, classes: [itemClass('class_b', 'attr_a')] };
const withoutClasses = { ...definitions, classes: [] };

const valueA = sent('attr_a', 'x');
const valueB = sent('attr_b', 'y');

function create(itemClassCode: string | null, attributes: AttributeInput[] = []) {
  return createItem(
    { ...write(), definitions },
    { ...newItem, itemClass: itemClassCode, attributes },
  );
}

function update(
  id: string,
  changes: { itemClass?: string | null; attributes?: AttributeInput[]; active?: boolean },
  packDefinitions: ItemDefinitionTopics = definitions,
) {
  return updateItem({ ...write(), definitions: packDefinitions }, id, {
    name: 'Item renamed',
    active: true,
    version: 1,
    ...changes,
  });
}

function countValues() {
  return scoped(admin(), (tx) => tx.$count(attributeValue));
}

async function storeVariant(itemId: string, code: string): Promise<void> {
  const { tenantId, id: actorId } = admin();
  await scoped(admin(), (tx) =>
    insertVariant(tx, {
      id: uuidv7(),
      itemId,
      code,
      label: code,
      sku: null,
      gtin: null,
      stamp: { tenantId, actorId, at: new Date(), version: 1 },
    }),
  );
}

describe('item class', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1459 TC1 refuses a new item that lacks what its class requires, naming every attribute', async () => {
    expect(await refusedFields(create('class_a'))).toEqual([
      { field: 'attributes.attr_a', message: 'Class "class_a" requires attribute "attr_a".' },
      { field: 'attributes.attr_b', message: 'Class "class_a" requires attribute "attr_b".' },
    ]);
    expect(await countItems(admin())).toBe(0);
  });

  it('#1459 TC2 names only the attribute still missing, and saves once both are sent', async () => {
    const refusals = await refusedFields(create('class_a', [valueA]));
    const created = await create('class_a', [valueA, valueB]);

    expect(refusals.map((refusal) => refusal.field)).toEqual(['attributes.attr_b']);
    expect(created.data).toMatchObject({ itemClass: 'class_a', version: 1 });
  });

  it('#1459 TC3 refuses a change to a class whose attributes the item lacks', async () => {
    const created = await create(null);

    const refusals = await refusedFields(update(created.data.id, { itemClass: 'class_a' }));

    expect(refusals.map((refusal) => refusal.field)).toEqual([
      'attributes.attr_a',
      'attributes.attr_b',
    ]);
  });

  it('#1459 TC3 changes to a class that requires nothing, removes the class, and audits both', async () => {
    const created = await create('class_a', [valueA, valueB]);

    const changed = await update(created.data.id, { itemClass: 'class_b' });
    const removed = await updateItem({ ...write(), definitions }, created.data.id, {
      name: 'Item renamed',
      active: true,
      itemClass: null,
      version: 2,
    });

    expect(changed.data.itemClass).toBe('class_b');
    expect(removed.data.itemClass).toBeNull();
    const history = await historyFor(admin(), 'item', created.data.id);
    expect(history.filter((entry) => entry.fieldName === 'item_class')).toMatchObject([
      { before: 'class_b', after: null },
      { before: 'class_a', after: 'class_b' },
      { after: 'class_a' },
    ]);
  });

  it('#1459 TC3 refuses a class whose variant attribute an active variant lacks', async () => {
    const created = await create(null);
    await storeVariant(created.data.id, 'S');

    expect(await refusedFields(update(created.data.id, { itemClass: 'class_c' }))).toEqual([
      {
        field: 'attributes.attr_variant',
        message: 'Class "class_c" requires attribute "attr_variant" on variant "S".',
      },
    ]);
  });

  it('#1459 TC4 refuses to clear a value that the class requires, and keeps it', async () => {
    const created = await create('class_a', [valueA, valueB]);

    const refusals = await refusedFields(
      update(created.data.id, { attributes: [sent('attr_a', null)] }),
    );

    expect(refusals.map((refusal) => refusal.field)).toEqual(['attributes.attr_a']);
    expect(await countValues()).toBe(2);
  });

  it('#1459 TC5 renames and deactivates an item that lacks a requirement the pack added later', async () => {
    const created = await create('class_b');

    const updated = await update(
      created.data.id,
      { itemClass: 'class_b', active: false },
      stricterDefinitions,
    );

    expect(updated.data).toMatchObject({ name: 'Item renamed', active: false, version: 2 });
  });

  it('#1459 TC7 refuses a class the pack does not list, on a new item and on a change', async () => {
    const refusal = { field: 'itemClass', message: 'Item class "class_z" is not defined.' };
    const created = await create(null);

    expect(
      await refusedFields(
        createItem(
          { ...write(), definitions },
          { ...newItem, code: 'ITEM-2', itemClass: 'class_z' },
        ),
      ),
    ).toEqual([refusal]);
    expect(await refusedFields(update(created.data.id, { itemClass: 'class_z' }))).toEqual([
      refusal,
    ]);
  });

  it('#1459 TC7 refuses a class when the host supplies no definitions, naming them', async () => {
    await expect(createItem(write(), { ...newItem, itemClass: 'class_a' })).rejects.toThrow(
      'the host supplied no `definitions`',
    );
  });

  it('#1459 TC8 keeps the class and writes no value when an update sends neither', async () => {
    const created = await create('class_a', [valueA, valueB]);

    const updated = await update(created.data.id, {});

    expect(updated.data).toMatchObject({ itemClass: 'class_a', version: 2 });
    expect(await countValues()).toBe(2);
  });

  it('#1459 TC8 raises the version once when the class and a value change together', async () => {
    const created = await create(null);

    const updated = await update(created.data.id, {
      itemClass: 'class_a',
      attributes: [valueA, valueB],
    });

    expect(updated.data).toMatchObject({ itemClass: 'class_a', version: 2 });
  });

  it('#1459 TC9 renames and deactivates an item whose class the pack no longer lists', async () => {
    const created = await create('class_b');

    const updated = await update(created.data.id, { active: false }, withoutClasses);

    expect(updated.data).toMatchObject({ itemClass: 'class_b', active: false });
  });
});
