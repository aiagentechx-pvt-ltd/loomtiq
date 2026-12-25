import { setTimeout as delay } from 'node:timers/promises';
import { asc, eq } from 'drizzle-orm';
import type { AttributeInput, ItemChange } from '@loomtiq/contracts';
import {
  createItem,
  createItemVariant,
  ItemChangeListeners,
  updateItem,
  updateItemVariant,
  type ItemDefinitionTopics,
} from '../../index';
import { findItem } from '../../infra/item-repository';
import { attributeValue } from '../../infra/schema';
import { definition, itemClass, newItem, refusedFields, sent } from './attribute-fixtures';
import { admin, ALL, countVariants, database, historyFor, scoped, write } from './helpers';

const attributes = [
  definition({ code: 'attr_item' }),
  definition({ code: 'attr_variant', appliesTo: ['variant'] }),
  definition({ code: 'attr_both', appliesTo: ['item', 'variant'] }),
];
const definitions: ItemDefinitionTopics = {
  attributes,
  classes: [
    itemClass('class_a', 'attr_variant'),
    itemClass('class_b', 'attr_both'),
    itemClass('class_c'),
  ],
};
/** The same pack after a release that added requirements to `class_c`. */
const stricterDefinitions: ItemDefinitionTopics = {
  attributes,
  classes: [itemClass('class_c', 'attr_item', 'attr_variant')],
};

const valueX = sent('attr_variant', 'x');
const missingOnS = {
  field: 'attributes.attr_variant',
  message: 'Class "class_a" requires attribute "attr_variant" on variant "S".',
};

async function savedItem(itemClassCode: string | null, values: AttributeInput[] = []) {
  const created = await createItem(
    { ...write(), definitions },
    { ...newItem, itemClass: itemClassCode, attributes: values },
  );
  return created.data;
}

function addVariant(
  itemId: string,
  values: AttributeInput[] = [],
  packDefinitions: ItemDefinitionTopics = definitions,
) {
  return createItemVariant(
    { ...write(), definitions: packDefinitions },
    { itemId, code: 'S', label: 'Small', attributes: values },
  );
}

function updateVariant(
  id: string,
  changes: { active?: boolean; label?: string; version?: number; attributes?: AttributeInput[] },
  packDefinitions: ItemDefinitionTopics = definitions,
) {
  return updateItemVariant({ ...write(), definitions: packDefinitions }, id, {
    label: 'Small',
    sku: null,
    gtin: null,
    active: true,
    version: 1,
    ...changes,
  });
}

function storedRows(variantId: string) {
  return scoped(admin(), (tx) =>
    tx
      .select()
      .from(attributeValue)
      .where(eq(attributeValue.variantId, variantId))
      .orderBy(asc(attributeValue.subjectVersion)),
  );
}

describe('attribute values saved with a variant', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it("#1460 TC1 adds a row stamped with the variant's version", async () => {
    const item = await savedItem(null);

    const added = await addVariant(item.id, [valueX]);
    await updateVariant(added.data.id, { attributes: [sent('attr_variant', 'y')] });

    expect(await storedRows(added.data.id)).toMatchObject([
      { itemId: item.id, attributeCode: 'attr_variant', subjectVersion: 1, valueText: 'x' },
      { itemId: item.id, attributeCode: 'attr_variant', subjectVersion: 2, valueText: 'y' },
    ]);
    const history = await historyFor(admin(), 'item_variant', added.data.id);
    expect(history.filter((entry) => entry.fieldName === 'attribute_attr_variant')).toMatchObject([
      { before: 'x', after: 'y' },
      { after: 'x' },
    ]);
  });

  it('#1460 TC2 refuses a code that applies only to an item, naming it', async () => {
    const item = await savedItem(null);

    expect(await refusedFields(addVariant(item.id, [sent('attr_item', 'x')]))).toEqual([
      {
        field: 'attributes[0].code',
        message: 'Attribute "attr_item" does not apply to variants.',
      },
    ]);
    expect(await countVariants(admin())).toBe(0);
  });

  it('#1460 TC3 adds a variant only with the attribute its class requires', async () => {
    const item = await savedItem('class_a');

    expect(await refusedFields(addVariant(item.id))).toEqual([missingOnS]);
    expect((await addVariant(item.id, [valueX])).data.version).toBe(1);
  });

  it('#1460 TC3 adds a variant although the item itself lacks a requirement added later', async () => {
    const item = await savedItem('class_c');

    const added = await addVariant(item.id, [valueX], stricterDefinitions);

    expect(added.data.code).toBe('S');
  });

  it('#1460 TC4 checks a variant when it is made active, and not when it is made inactive', async () => {
    const item = await savedItem('class_a');
    const added = await addVariant(item.id, [valueX]);

    const cleared = await updateVariant(added.data.id, {
      active: false,
      attributes: [sent('attr_variant', null)],
    });
    const refusals = await refusedFields(updateVariant(added.data.id, { version: 2 }));

    expect(cleared.data.active).toBe(false);
    expect(refusals).toEqual([missingOnS]);
  });

  it('#1460 TC5 needs no value of its own for a code that the item already has', async () => {
    const item = await savedItem('class_b', [sent('attr_both', 'x')]);

    const added = await addVariant(item.id);
    await updateVariant(added.data.id, { active: false });
    const activated = await updateVariant(added.data.id, { version: 2 });

    expect(activated.data).toMatchObject({ active: true, version: 3 });
    expect(await storedRows(added.data.id)).toEqual([]);
  });

  it("#1460 TC6 raises the variant's version, not the item's, and tells the listeners", async () => {
    const item = await savedItem(null);
    const added = await addVariant(item.id);
    const seen: ItemChange[] = [];
    const listeners = new ItemChangeListeners();
    listeners.register(async ({ change }) => {
      seen.push(change);
    });

    const updated = await updateItemVariant(
      { ...write(admin(), ALL, listeners), definitions },
      added.data.id,
      { label: 'Small', sku: null, gtin: null, active: true, version: 1, attributes: [valueX] },
    );

    expect(updated.data.version).toBe(2);
    expect(await scoped(admin(), (tx) => findItem(tx, item.id))).toMatchObject({ version: 1 });
    expect(seen).toEqual([{ item, variant: updated.data }]);
  });

  it('#1460 TC7 adds a clearing row for a value of the variant', async () => {
    const item = await savedItem(null);
    const added = await addVariant(item.id, [valueX]);

    await updateVariant(added.data.id, { attributes: [sent('attr_variant', null)] });

    expect(await storedRows(added.data.id)).toMatchObject([
      { cleared: false },
      { cleared: true, valueText: null },
    ]);
  });

  it('#1460 TC7 refuses to clear a value that the class requires of an active variant', async () => {
    const item = await savedItem('class_a');
    const added = await addVariant(item.id, [valueX]);

    const refusals = await refusedFields(
      updateVariant(added.data.id, { attributes: [sent('attr_variant', null)] }),
    );

    expect(refusals).toEqual([missingOnS]);
    expect(await storedRows(added.data.id)).toHaveLength(1);
  });

  it('#1460 TC8 edits and deactivates an active variant that lacks a requirement added later', async () => {
    const item = await savedItem('class_c');
    const added = await addVariant(item.id);

    const edited = await updateVariant(added.data.id, { label: 'Smaller' }, stricterDefinitions);
    const deactivated = await updateVariant(
      added.data.id,
      { active: false, version: 2 },
      stricterDefinitions,
    );

    expect(edited.data.label).toBe('Smaller');
    expect(deactivated.data.active).toBe(false);
  });

  it('#1460 TC9 stores the reason on each value of the variant', async () => {
    const item = await savedItem(null);

    const added = await addVariant(item.id, [
      { ...valueX, reason: 'Supplier sheet' },
      { ...sent('attr_both', 'y'), reason: 'Measured again' },
    ]);

    const reasons = (await storedRows(added.data.id)).map((row) => row.reason);
    expect(reasons.sort()).toEqual(['Measured again', 'Supplier sheet']);
  });

  it('#1460 TC3 checks a new variant against a class that another save is just setting', async () => {
    const item = await savedItem(null);
    let variantRefusals: ReturnType<typeof refusedFields> | undefined;
    const listeners = new ItemChangeListeners();
    // Runs after the item's row has the class and before that save commits.
    listeners.register(async () => {
      variantRefusals = refusedFields(addVariant(item.id));
      await Promise.race([variantRefusals, delay(500)]);
    });

    await updateItem({ ...write(admin(), ALL, listeners), definitions }, item.id, {
      name: item.name,
      active: true,
      itemClass: 'class_a',
      version: 1,
    });

    expect(await variantRefusals).toEqual([missingOnS]);
  });
});
