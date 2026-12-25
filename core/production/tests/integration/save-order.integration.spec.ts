import { and, asc, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import { overwriteDraftOrder } from '../../infra/order-repository';
import {
  productionOrder,
  productionOrderOutput,
  productionOrderStatusEvent,
} from '../../infra/order-schema';
import { asPlanner } from './order-fixture';
import {
  author,
  colleague,
  items,
  orders,
  otherBranch,
  places,
  recipes,
  refusalOf,
  requestBy,
  saveBody,
  variants,
  type PlaceKey,
} from './recipe-command-fixture';
import {
  database,
  home,
  insertOutput,
  insertRecipe,
  insertVersion,
  otherTenant,
} from './recipe-fixture';

let recipeVersionId: string;

/** A version of the recipe of the made item, by percentage in kilograms, published. */
async function publishedVersion() {
  const draft = (await recipes().saveVersion(requestBy(author()), saveBody())).data;
  const { recipeVersionId: id, version: expectedVersion } = draft;
  const command = { commandId: uuidv7(), recipeVersionId: id, expectedVersion };
  return (await recipes().publishVersion(requestBy(colleague()), command)).data.recipeVersionId;
}

beforeEach(async () => {
  await database.reset();
  recipeVersionId = await publishedVersion();
});

const pieces = { value: '10', unit: 'H87' };
const packedItem = { itemId: items.packed.id, quantity: pieces };

const orderBody = (change: object = {}) => ({
  commandId: uuidv7(),
  itemId: items.made.id,
  quantity: { value: '1000', unit: 'KGM' },
  productionPlaceId: places().line.id,
  neededBy: '2027-01-15',
  recipeVersionId,
  ...change,
});

const save = async (change: object = {}, user: SeededUser = author()) =>
  (await orders().save(requestBy(user), orderBody(change))).data;

const refusedSave = (change: object, user: SeededUser = author()) =>
  refusalOf(orders().save(requestBy(user), orderBody(change)));

const storedOrders = () => asPlanner((tx) => tx.select().from(productionOrder));
const storedOutputs = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderOutput).orderBy(asc(productionOrderOutput.outputNumber)),
  );
const storedEvents = () => asPlanner((tx) => tx.select().from(productionOrderStatusEvent));

describe('saving a new order', () => {
  it('#1499 TC1 stores a draft without a number, and the event of it', async () => {
    const { orderId, version } = await save({ packedOutputs: [packedItem] });
    expect(version).toBe(1);
    expect(await storedOrders()).toMatchObject([
      {
        id: orderId,
        number: null,
        status: 'draft',
        itemId: items.made.id,
        variantId: null,
        quantityValue: '1000.000000',
        quantityUnit: 'KGM',
        productionPlaceId: places().line.id,
        neededBy: '2027-01-15',
        recipeVersionId,
        materialRequestId: null,
      },
    ]);
    expect(await storedEvents()).toMatchObject([
      {
        orderId,
        fromStatus: null,
        toStatus: 'draft',
        reason: 'saved',
        createdBy: author().id,
        createdByName: author().email,
      },
    ]);
  });

  it('#1499 numbers the packed items after the outputs of the recipe', async () => {
    const { orderId } = await save({ packedOutputs: [packedItem] });
    expect(await storedOutputs()).toMatchObject([
      { orderId, outputNumber: 2, role: 'packed', itemId: items.packed.id, expectedUnit: 'H87' },
    ]);
  });

  it('#1499 TC2 refuses a draft or retired version, and one of another item', async () => {
    const versions = await asPlanner(async (tx) => {
      const recipeId = await insertRecipe(tx, home(), { outputItemId: items.binder.id });
      const ofItem = (status: string, versionNumber: number) =>
        insertVersion(tx, home(), { recipeId, status, versionNumber });
      return {
        published: await ofItem('published', 1),
        draft: await ofItem('draft', 2),
        retired: await ofItem('retired', 3),
      };
    });
    const notUsable = { code: 'order_recipe_version_not_usable' };
    const ofBinder = { itemId: items.binder.id };
    for (const id of [versions.draft, versions.retired, uuidv7()]) {
      expect(await refusedSave({ ...ofBinder, recipeVersionId: id })).toMatchObject(notUsable);
    }
    expect(await refusedSave({ recipeVersionId: versions.published })).toMatchObject(notUsable);
    expect(await storedOrders()).toEqual([]);
  });

  it('#1496 TC5 refuses a version that was retired', async () => {
    const command = { commandId: uuidv7(), recipeVersionId, expectedVersion: 2 };
    await recipes().retireVersion(requestBy(author()), command);
    expect(await refusedSave({})).toMatchObject({ code: 'order_recipe_version_not_usable' });
  });

  it('#1499 TC4 gives a repeated command its first result', async () => {
    const body = orderBody();
    const request = requestBy(author());
    const first = await orders().save(request, body);
    expect(await orders().save(request, body)).toEqual(first);
    expect(await storedOrders()).toHaveLength(1);
    const other = { ...body, neededBy: '2027-01-16' };
    expect(await refusalOf(orders().save(request, other))).toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('#1499 TC5 refuses items and variants that are not usable', async () => {
    const madeOfOther = { variantId: variants.ofBinder.id };
    const retiredItem = { itemId: items.retired.id, quantity: pieces };
    const inactive = { code: 'order_item_inactive' };
    const named = (field: string) => ({ ...inactive, fields: [{ field }] });
    const version = await asPlanner(async (tx) => {
      const output = { outputItemId: items.made.id, outputVariantId: variants.ofBinder.id };
      const recipeId = await insertRecipe(tx, home(), output);
      return insertVersion(tx, home(), { recipeId, status: 'published' });
    });
    expect(await refusedSave({ ...madeOfOther, recipeVersionId: version })).toMatchObject(
      named('itemId'),
    );
    expect(await refusedSave({ packedOutputs: [packedItem, retiredItem] })).toMatchObject(
      named('packedOutputs.1.itemId'),
    );
  });

  it.each<PlaceKey>(['closedLine', 'store', 'lineElsewhere'])(
    '#1499 TC5 refuses the place %s',
    async (key) => {
      const { id, code } = places()[key];
      expect(await refusedSave({ productionPlaceId: id })).toMatchObject({
        code: 'order_place_not_production',
        fields: [{ field: 'productionPlaceId', message: expect.stringContaining(code) }],
      });
    },
  );

  it('#1499 refuses a quantity that does not convert to the unit of the recipe', async () => {
    expect(await refusedSave({ quantity: { value: '5', unit: 'LTR' } })).toMatchObject({
      code: 'order_quantity_unit_mismatch',
      fields: [{ field: 'quantity.unit', message: expect.stringContaining('LTR, KGM') }],
    });
    expect(await save({ quantity: { value: '5000', unit: 'GRM' } })).toMatchObject({ version: 1 });
  });

  it('#1499 refuses a part of a unit that comes whole', async () => {
    const version = await asPlanner(async (tx) => {
      const recipeId = await insertRecipe(tx, home(), { outputItemId: items.packed.id });
      return insertVersion(tx, home(), { recipeId, status: 'published', batchUnit: 'H87' });
    });
    const inPieces = (value: string) => ({
      itemId: items.packed.id,
      recipeVersionId: version,
      quantity: { value, unit: 'H87' },
    });
    expect(await refusedSave(inPieces('10.5'))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'quantity.value' }],
    });
    expect(await save(inPieces('10.0'))).toMatchObject({ version: 1 });
  });

  it('#1499 refuses pieces in another unit than the one that counts the item', async () => {
    const inKilograms = { itemId: items.binder.id, quantity: { value: '5', unit: 'KGM' } };
    const inDozens = { itemId: items.packed.id, quantity: { value: '1', unit: 'DZN' } };
    for (const packed of [inKilograms, inDozens]) {
      expect(await refusedSave({ packedOutputs: [packed] })).toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'packedOutputs.0.quantity.unit' }],
      });
    }
  });

  it('#1499 refuses a packed item twice, also when its id comes in capitals', async () => {
    const again = { ...packedItem, itemId: items.packed.id.toUpperCase() };
    expect(await refusedSave({ packedOutputs: [packedItem, again] })).toMatchObject({
      fields: [{ field: 'packedOutputs' }],
    });
  });

  it('#1499 refuses a packed item that is an output of the recipe already', async () => {
    const withCoProduct = await asPlanner(async (tx) => {
      const recipeId = await insertRecipe(tx, home(), { outputItemId: items.binder.id });
      const id = await insertVersion(tx, home(), { recipeId, status: 'published' });
      const coProduct = { role: 'co_product', itemId: items.packed.id } as const;
      await insertOutput(tx, home(), { recipeVersionId: id, outputNumber: 2, ...coProduct });
      return id;
    });
    const change = { itemId: items.binder.id, recipeVersionId: withCoProduct };
    const inCapitals = { ...packedItem, itemId: items.packed.id.toUpperCase() };
    expect(await refusedSave({ ...change, packedOutputs: [inCapitals] })).toMatchObject({
      code: 'order_output_repeated',
      fields: [{ field: 'packedOutputs.0.itemId' }],
    });
  });

  it('#1499 needs an active branch and the right to save orders', async () => {
    const body = orderBody();
    const withoutBranch = requestBy(author(), ['production.order.save'], null);
    await expect(orders().save(withoutBranch, body)).rejects.toThrow('Choose a branch');
    const reader = requestBy(author(), ['production.order.view']);
    await expect(orders().save(reader, body)).rejects.toThrow('order.save');
  });
});

describe('editing an order', () => {
  it('#1499 TC3 writes a draft over, its packed items too, and adds no event', async () => {
    const { orderId } = await save({ packedOutputs: [packedItem] });
    const draft = { orderId, expectedVersion: 1 };
    const packedOutputs = [{ ...packedItem, quantity: { ...pieces, value: '12' } }];
    const change = { draft, neededBy: '2027-02-01', packedOutputs };
    expect(await save(change, colleague())).toMatchObject({ orderId, version: 2 });
    expect(await storedOrders()).toMatchObject([
      { id: orderId, neededBy: '2027-02-01', version: 2, updatedBy: colleague().id },
    ]);
    expect(await storedOutputs()).toMatchObject([{ outputNumber: 2, expectedValue: '12.000000' }]);
    expect(await storedEvents()).toHaveLength(1);
  });

  it('#1499 audits what an edit changed, and nothing else', async () => {
    const { orderId } = await save();
    const inCapitals = { recipeVersionId: recipeVersionId.toUpperCase() };
    await save({ draft: { orderId, expectedVersion: 1 }, neededBy: '2027-02-01', ...inCapitals });
    const audits = await asPlanner((tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(and(eq(auditEntryProbe.entityId, orderId), eq(auditEntryProbe.action, 'update'))),
    );
    const changes = audits.filter(({ fieldName }) => fieldName !== 'write_outcome');
    expect(changes).toEqual([
      expect.objectContaining({
        entityId: orderId,
        fieldName: 'needed_by',
        beforeValue: '2027-01-15',
        afterValue: '2027-02-01',
      }),
    ]);
  });

  it('#1499 TC3 leaves an order that was released as it is, in the repository too', async () => {
    const { orderId } = await save();
    await asPlanner((tx) => tx.update(productionOrder).set({ status: 'released', number: 'PO-1' }));
    const before = await storedOrders();
    // The item is refused later than the status, so a person learns first that nothing can change.
    const change = { draft: { orderId, expectedVersion: 1 }, itemId: items.retired.id };
    expect(await refusedSave(change)).toMatchObject({ code: 'order_not_draft' });
    const [order] = before;
    if (order === undefined) {
      throw new Error('the order was not stored');
    }
    const stamp = { tenantId: home().id, actorId: author().id, at: new Date(), version: 1 };
    const { branchId } = order;
    const draft = { id: orderId, branchId, content: order, packedOutputs: [], stamp };
    expect(await asPlanner((tx) => overwriteDraftOrder(tx, { ...draft, readVersion: 1 }))).toBe(
      'refused',
    );
    expect(await storedOrders()).toEqual(before);
  });

  it('#1499 refuses a draft that was saved since it was read', async () => {
    const { orderId } = await save();
    const draft = { orderId, expectedVersion: 1 };
    await save({ draft });
    expect(await refusedSave({ draft })).toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 2 },
    });
  });

  it('#1499 TC6 does not find an order of another tenant, or of another branch', async () => {
    const { orderId } = await save();
    const body = orderBody({ draft: { orderId, expectedVersion: 1 } });
    const notFound = { code: 'order_not_found' };
    const stranger = requestBy(otherTenant().users.corporate);
    expect(await refusalOf(orders().save(stranger, body))).toMatchObject(notFound);
    const elsewhere = requestBy(author(), undefined, otherBranch());
    expect(await refusalOf(orders().save(elsewhere, body))).toMatchObject(notFound);
    const seen = await asUser(database, otherTenant().users.corporate, (tx) =>
      tx.select().from(productionOrder),
    );
    expect(seen).toEqual([]);
  });
});
