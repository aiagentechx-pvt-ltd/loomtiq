import type { ItemDefinitionTopics } from '../../index';
import { definition, itemClass, newItem, refusedFields, sent } from './attribute-fixtures';
import { admin, countItems, database, itemRoutes, requestOf } from './helpers';

const definitions: ItemDefinitionTopics = {
  attributes: [definition({ code: 'attr_a' }), definition({ code: 'attr_b' })],
  classes: [itemClass('class_a', 'attr_a', 'attr_b'), itemClass('class_b', 'attr_a')],
};
const bothValues = [sent('attr_a', 'x'), sent('attr_b', 'y')];

describe('item write routes', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1463 TC1 creates an item with its class and answers it', async () => {
    const routes = itemRoutes(definitions);

    const created = await routes.create(requestOf(admin()), {
      ...newItem,
      itemClass: 'class_a',
      attributes: bothValues,
    });
    const read = await routes.detail(requestOf(admin()), created.data.id);

    expect(created.data).toMatchObject({ code: 'ITEM-1', itemClass: 'class_a', version: 1 });
    expect(read.data).toMatchObject({
      ...created.data,
      attributes: [{ code: 'attr_a' }, { code: 'attr_b' }],
    });
  });

  it('#1463 TC2 refuses a new item without the required attributes, naming every one', async () => {
    const refusals = await refusedFields(
      itemRoutes(definitions).create(requestOf(admin()), { ...newItem, itemClass: 'class_a' }),
    );

    expect(refusals.map((refusal) => refusal.field)).toEqual([
      'attributes.attr_a',
      'attributes.attr_b',
    ]);
    expect(await countItems(admin())).toBe(0);
  });

  it('#1463 TC3 answers a stale version with the conflict', async () => {
    const routes = itemRoutes(definitions);
    const created = await routes.create(requestOf(admin()), newItem);
    const change = { name: 'Item two', active: true, version: 1 };
    await routes.update(requestOf(admin()), created.data.id, change);

    await expect(routes.update(requestOf(admin()), created.data.id, change)).rejects.toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 2 },
    });
  });

  it('#1463 TC4 saves a changed class and value together at one new version', async () => {
    const routes = itemRoutes(definitions);
    const created = await routes.create(requestOf(admin()), newItem);

    await routes.update(requestOf(admin()), created.data.id, {
      name: newItem.name,
      active: true,
      itemClass: 'class_b',
      attributes: [sent('attr_a', 'x')],
      version: 1,
    });

    expect((await routes.detail(requestOf(admin()), created.data.id)).data).toMatchObject({
      itemClass: 'class_b',
      attributes: [{ code: 'attr_a', value: 'x' }],
      version: 2,
    });
  });

  it('#1463 TC5 refuses a user without the key of the action', async () => {
    const routes = itemRoutes(definitions);
    const viewer = requestOf(admin(), ['master-data.item.view']);
    const created = await routes.create(requestOf(admin()), newItem);
    const refused = { code: 'AUTH-005' };

    await expect(routes.create(viewer, { ...newItem, code: 'ITEM-2' })).rejects.toMatchObject(
      refused,
    );
    await expect(
      routes.update(viewer, created.data.id, { name: 'X', active: true, version: 1 }),
    ).rejects.toMatchObject(refused);
    await expect(async () => routes.create({}, newItem)).rejects.toMatchObject({
      code: 'AUTH-001',
    });
  });
});
