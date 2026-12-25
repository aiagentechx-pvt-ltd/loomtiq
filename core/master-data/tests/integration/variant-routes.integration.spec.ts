import type { AttributeInput, ItemDefinitions } from '@loomtiq/contracts';
import { ItemController } from '../../api/item.controller';
import { ItemDefinitionsController } from '../../api/item-definitions.controller';
import { ItemImportController } from '../../api/item-import.controller';
import { MasterDataModule, type ItemDefinitionTopics } from '../../index';
import { definition, itemClass, newItem, refusedFields, sent } from './attribute-fixtures';
import {
  admin,
  branchUser,
  countVariants,
  database,
  itemAdminDeps,
  itemRoutes,
  otherAdmin,
  requestOf,
} from './helpers';

const definitions: ItemDefinitionTopics = {
  attributes: [
    definition({ code: 'attr_variant', appliesTo: ['variant'] }),
    definition({ code: 'attr_both', appliesTo: ['item', 'variant'] }),
  ],
  classes: [itemClass('class_a', 'attr_variant')],
};
const NOT_FOUND = { code: 'WRITE-002' };
const newVariant = { code: 'S', label: 'Small', attributes: [sent('attr_variant', 'x')] };
const variantUpdate = { label: 'Smaller', sku: null, gtin: null, active: true, version: 1 };

const routes = () => itemRoutes(definitions);

async function savedItemId(code: string, attributes: AttributeInput[] = []): Promise<string> {
  const item = { ...newItem, code, itemClass: 'class_a', attributes };
  return (await routes().create(requestOf(admin()), item)).data.id;
}

async function savedVariantId(itemId: string): Promise<string> {
  return (await routes().createVariant(requestOf(admin()), itemId, newVariant)).data.id;
}

describe('variant and definition routes', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1464 TC2 reads the variants of an item, each value saying whose it is', async () => {
    const itemId = await savedItemId('ITEM-1', [sent('attr_both', 'shared')]);
    await savedVariantId(itemId);

    const read = await routes().variants(requestOf(admin()), itemId);

    expect(read.data).toMatchObject([
      {
        code: 'S',
        attributes: [
          { code: 'attr_both', value: 'shared', from: 'item' },
          { code: 'attr_variant', value: 'x', from: 'variant' },
        ],
      },
    ]);
  });

  it('#1464 TC2 answers an empty list for an item without variants', async () => {
    const itemId = await savedItemId('ITEM-1');

    expect((await routes().variants(requestOf(admin()), itemId)).data).toEqual([]);
  });

  it('#1464 TC3 refuses a variant without the attribute its class requires, naming it', async () => {
    const itemId = await savedItemId('ITEM-1');

    const refusals = await refusedFields(
      routes().createVariant(requestOf(admin()), itemId, { code: 'S', label: 'Small' }),
    );

    expect(refusals.map((refusal) => refusal.field)).toEqual(['attributes.attr_variant']);
    expect(await countVariants(admin())).toBe(0);
  });

  it('#1464 TC4 saves a variant, and answers a stale version with the conflict', async () => {
    const itemId = await savedItemId('ITEM-1');
    const path = { id: itemId, variantId: await savedVariantId(itemId) };

    const updated = await routes().updateVariant(requestOf(admin()), path, variantUpdate);

    expect(updated.data).toMatchObject({ label: 'Smaller', version: 2 });
    await expect(
      routes().updateVariant(requestOf(admin()), path, variantUpdate),
    ).rejects.toMatchObject({ code: 'WRITE-003', conflict: { version: 2 } });
  });

  it('#1464 TC5 adds the item and definition routes when the host registers the module', () => {
    const deps = itemAdminDeps(definitions);

    expect(MasterDataModule.register(deps)).toMatchObject({
      module: MasterDataModule,
      controllers: [ItemController, ItemDefinitionsController, ItemImportController],
      providers: [{ useValue: deps }],
    });
  });

  it("#1464 TC5 returns the host's classes and attributes with their labels", () => {
    const view: ItemDefinitions = {
      classes: [{ code: 'class_a', label: 'Class A', required: ['attr_a'] }],
      attributes: [
        {
          code: 'attr_a',
          label: 'Attribute A',
          appliesTo: ['item'],
          valueType: 'text',
          unit: null,
          allowedValues: [],
        },
      ],
    };
    const withView = new ItemDefinitionsController(itemAdminDeps(definitions, view));
    const withoutTopics = new ItemDefinitionsController(itemAdminDeps(definitions));

    expect(withView.definitions(requestOf(admin())).data).toEqual(view);
    expect(withoutTopics.definitions(requestOf(admin())).data).toEqual({
      classes: [],
      attributes: [],
    });
    expect(() => withView.definitions(requestOf(branchUser()))).toThrow('Missing permission');
  });

  it("#1464 TC6 answers not found for another tenant's item and variant", async () => {
    const itemId = await savedItemId('ITEM-1');
    const path = { id: itemId, variantId: await savedVariantId(itemId) };
    const stranger = requestOf(otherAdmin());

    await expect(routes().variants(stranger, itemId)).rejects.toMatchObject(NOT_FOUND);
    await expect(routes().updateVariant(stranger, path, variantUpdate)).rejects.toMatchObject(
      NOT_FOUND,
    );
  });

  it('#1464 TC6 answers not found for a variant of another item than the path names', async () => {
    const variantId = await savedVariantId(await savedItemId('ITEM-1'));
    const path = { id: await savedItemId('ITEM-2'), variantId };

    await expect(
      routes().updateVariant(requestOf(admin()), path, variantUpdate),
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it('#1464 TC6 finds the item and the variant by their ids in capitals', async () => {
    const itemId = await savedItemId('ITEM-1');
    const variantId = await savedVariantId(itemId);
    const path = { id: itemId.toUpperCase(), variantId: variantId.toUpperCase() };

    const updated = await routes().updateVariant(requestOf(admin()), path, {
      ...variantUpdate,
      itemId,
    });

    expect(updated.data).toMatchObject({ id: variantId, label: 'Smaller' });
  });

  it('#1464 TC7 refuses a body that names another item than the path', async () => {
    const itemId = await savedItemId('ITEM-1');
    const otherId = await savedItemId('ITEM-2');

    expect(
      await refusedFields(
        routes().createVariant(requestOf(admin()), itemId, { ...newVariant, itemId: otherId }),
      ),
    ).toEqual([{ field: 'itemId', message: 'The item id in the address and the body differ.' }]);
  });
});
