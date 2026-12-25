import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { deriveCommandId } from '@loomtiq/write';
import {
  productionOrder,
  productionOrderLine,
  productionOrderOutput,
  productionOrderStatusEvent,
} from '../../infra/order-schema';
import type { ProductionPorts } from '../../index';
import { INVENTORY_KEYS, storedRequests, TODAY, wiredToInventory } from './inventory-fixture';
import { asPlanner } from './order-fixture';
import {
  ALL_KEYS,
  author,
  byQuantity,
  colleague,
  items,
  orders,
  recipes,
  refusalOf,
  requestBy,
  saveBody,
} from './recipe-command-fixture';
import { database } from './recipe-fixture';

let wired: Awaited<ReturnType<typeof wiredToInventory>>;

const planner = () => requestBy(author(), [...ALL_KEYS, ...INVENTORY_KEYS]);
const tolerance = { underPercent: '1', overPercent: '1' };

/** A recipe version written by one person and published by another. */
async function publish(change: object = {}) {
  const { data: draft } = await recipes().saveVersion(requestBy(author()), saveBody(change));
  const { recipeId, recipeVersionId, version: expectedVersion } = draft;
  await recipes().publishVersion(requestBy(colleague()), {
    commandId: uuidv7(),
    recipeVersionId,
    expectedVersion,
  });
  return { recipeId, recipeVersionId };
}

/** Half a kilogram of the made item and one of the filler, for each piece. */
const packedRecipe = (change: object = {}) => ({
  recipe: { kind: 'new', outputItemId: items.packed.id },
  ...byQuantity,
  baseBatch: { value: '1', unit: 'H87' },
  lines: [
    { itemId: items.made.id, quantity: { value: '0.5', unit: 'KGM' }, tolerance },
    { itemId: items.filler.id, quantity: { value: '1', unit: 'KGM' }, tolerance, stage: 'Pack' },
  ],
  outputs: [{ role: 'main', itemId: items.packed.id, expected: { kind: 'share', percent: '100' } }],
  ...change,
});

const tenPieces = { itemId: items.packed.id, quantity: { value: '10', unit: 'H87' } };

async function saveOrder(recipeVersionId: string, change: object = {}) {
  const { data: draft } = await orders(wired.ports).save(planner(), {
    commandId: uuidv7(),
    itemId: items.made.id,
    quantity: { value: '1000', unit: 'KGM' },
    productionPlaceId: wired.placeId,
    neededBy: '2027-01-15',
    recipeVersionId,
    ...change,
  });
  return { commandId: uuidv7(), orderId: draft.orderId, expectedVersion: draft.version };
}

const release = (body: object, ports: ProductionPorts = wired.ports) =>
  orders(ports).release(planner(), body);

const storedOrders = () =>
  asPlanner((tx) => tx.select().from(productionOrder).orderBy(asc(productionOrder.id)));
const storedLines = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderLine).orderBy(asc(productionOrderLine.lineNumber)),
  );
const storedOutputs = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderOutput).orderBy(asc(productionOrderOutput.outputNumber)),
  );
const storedEvents = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderStatusEvent).orderBy(asc(productionOrderStatusEvent.id)),
  );

/** The next release still gets the first number, and nothing of the refused one is stored. */
async function expectNothingReleased(recipeVersionId: string) {
  expect(await storedOrders()).toMatchObject([{ status: 'draft', number: null }]);
  expect(await storedLines()).toEqual([]);
  expect(await storedRequests()).toEqual([]);
  const { data: next } = await release(await saveOrder(recipeVersionId));
  expect(next.number).toBe('PO-00001');
}

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
});

describe('releasing an order', () => {
  it('#1500 TC1 copies the recipe at exact quantities, and requests the stock for the order', async () => {
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId, { quantity: { value: '1000.001', unit: 'KGM' } });
    const { data: released } = await release(body);
    expect(released).toMatchObject({
      orderId: body.orderId,
      status: 'released',
      version: 2,
      number: 'PO-00001',
    });
    expect(await storedLines()).toMatchObject([
      {
        lineNumber: 1,
        itemId: items.binder.id,
        stage: 'Grind',
        exactValue: '600.00060000000000',
        roundedValue: '600.001000',
        baseUnit: 'KGM',
        residueValue: null,
        packedOutputNumber: null,
      },
      {
        lineNumber: 2,
        itemId: items.filler.id,
        exactValue: '400.00040000000000',
        roundedValue: '400.000000',
        residueValue: '0.00000000000000',
        residueUnit: 'KGM',
      },
    ]);
    const [request, ...others] = await storedRequests();
    expect(others).toEqual([]);
    expect(request).toMatchObject({
      materialRequestId: released.materialRequestId,
      forDocument: { type: 'production_order', code: 'PO-00001' },
      neededBy: '2027-01-15',
      toLocation: { id: wired.placeId },
      lines: [
        { item: { id: items.binder.id }, requested: { value: '606.001', unit: 'KGM' } },
        { item: { id: items.filler.id }, requested: { value: '404', unit: 'KGM' } },
      ],
    });
  });

  it('#1500 TC2 requests two lines of one item as one, with their upper limits added', async () => {
    const line = (percentage: string, stage: string) => ({
      itemId: items.binder.id,
      percentage,
      stage,
      tolerance,
    });
    const { recipeVersionId } = await publish({ lines: [line('70', 'Grind'), line('30', 'Mix')] });
    await release(await saveOrder(recipeVersionId));
    expect(await storedLines()).toHaveLength(2);
    expect(await storedRequests()).toMatchObject([
      { lines: [{ item: { id: items.binder.id }, requested: { value: '1010', unit: 'KGM' } }] },
    ]);
  });

  it('#1500 TC3 takes the number at the release, and two at once get two', async () => {
    const { recipeVersionId } = await publish();
    const bodies = [await saveOrder(recipeVersionId), await saveOrder(recipeVersionId)];
    expect((await storedOrders()).map(({ number }) => number)).toEqual([null, null]);
    const released = await Promise.all(bodies.map((body) => release(body)));
    const numbers = released.map(({ data: { number } }) => number).sort();
    expect(numbers).toEqual(['PO-00001', 'PO-00002']);
  });

  it('#1500 TC4, #1853 TC4 requests the stock once when the release is sent again', async () => {
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId);
    const sent: string[] = [];
    const listening: ProductionPorts = {
      ...wired.ports,
      raiseMaterialRequest: (call) => {
        sent.push(call.command.commandId);
        return wired.ports.raiseMaterialRequest(call);
      },
    };
    const first = await release(body, listening);
    expect(await release(body, listening)).toEqual(first);
    expect(sent).toEqual([deriveCommandId(body.commandId, 'raise_material_request')]);
    expect(await storedRequests()).toHaveLength(1);
    const again = await refusalOf(release({ ...body, commandId: uuidv7(), expectedVersion: 2 }));
    expect(again).toMatchObject({ code: 'order_step_not_allowed' });
    expect(await storedRequests()).toHaveLength(1);
  });

  it('#1500 TC5 refuses a residue that does not fit, with its figure, and uses no number', async () => {
    const inPieces = { itemId: items.binder.id, percentage: '100', tolerance };
    const { recipeVersionId } = await publish({ lines: [inPieces] });
    const body = await saveOrder(recipeVersionId, { quantity: { value: '10.0001', unit: 'KGM' } });
    const refusal = await refusalOf(release(body));
    expect(refusal).toMatchObject({
      code: 'order_residue_does_not_fit',
      fields: [{ message: expect.stringContaining('0.0001 KGM on line 1') }],
    });
    await expectNothingReleased(recipeVersionId);
  });

  it('#1500 TC6 writes who released it, and a later version leaves the copy as it is', async () => {
    const { recipeId, recipeVersionId } = await publish();
    await release(await saveOrder(recipeVersionId));
    expect(await storedEvents()).toMatchObject([
      { reason: 'saved' },
      {
        fromStatus: 'draft',
        toStatus: 'released',
        reason: 'released',
        createdBy: author().id,
        createdByName: author().email,
        createdAt: expect.any(Date),
      },
    ]);
    const before = await storedLines();
    await publish({ recipe: { kind: 'existing', recipeId }, ...byQuantity });
    expect(await storedLines()).toEqual(before);
  });

  it('#1500 TC7 leaves no request and no number when it is rolled back', async () => {
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId);
    const failing: ProductionPorts = {
      ...wired.ports,
      raiseMaterialRequest: async (call) => {
        await wired.ports.raiseMaterialRequest(call);
        throw new Error('the connection was lost');
      },
    };
    await expect(release(body, failing)).rejects.toThrow('the connection was lost');
    await expectNothingReleased(recipeVersionId);
  });

  it('#1500 TC8, #1853 TC5 refuses a version that was retired since the order was saved, and uses no number', async () => {
    const { recipeId, recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId);
    await recipes().retireVersion(planner(), {
      commandId: uuidv7(),
      recipeVersionId,
      expectedVersion: 2,
    });
    expect(await refusalOf(release(body))).toMatchObject({
      code: 'order_recipe_version_not_usable',
    });
    const next = await publish({ recipe: { kind: 'existing', recipeId } });
    await expectNothingReleased(next.recipeVersionId);
  });

  it('#1853 TC1 refuses an order too small for one of its lines, and uses no number', async () => {
    const [binder] = byQuantity.lines;
    const small = { itemId: items.filler.id, quantity: { value: '0.004', unit: 'KGM' }, tolerance };
    const { recipeVersionId } = await publish({ ...byQuantity, lines: [binder, small] });
    const body = await saveOrder(recipeVersionId, { quantity: { value: '1', unit: 'KGM' } });
    expect(await refusalOf(release(body))).toMatchObject({
      fields: [{ field: 'orderId', message: 'The quantity is too small for line 2.' }],
    });
    await expectNothingReleased(recipeVersionId);
  });

  it('#1853 TC2 refuses a balance line that the rounding of the others uses up', async () => {
    const half = { percentage: '49.95', tolerance };
    const { recipeVersionId } = await publish({
      lines: [
        { itemId: items.binder.id, ...half },
        { itemId: items.filler.id, ...half },
        { itemId: items.made.id, percentage: '0.1', tolerance, balance: true },
      ],
    });
    const body = await saveOrder(recipeVersionId, { quantity: { value: '1', unit: 'KGM' } });
    expect(await refusalOf(release(body))).toMatchObject({
      fields: [{ field: 'orderId', message: 'The quantity is too small for line 3.' }],
    });
    await expectNothingReleased(recipeVersionId);
  });

  it('#1853 TC3 releases a linked line however small it is', async () => {
    const linked = {
      itemId: items.liquid.id,
      quantity: { value: '0.004', unit: 'KGM' },
      tolerance,
      linkAttributeKey: 'density',
      linkRule: 'divide',
    };
    const lines = [...byQuantity.lines, linked];
    const { recipeVersionId } = await publish({ ...byQuantity, lines });
    await release(await saveOrder(recipeVersionId, { quantity: { value: '1', unit: 'KGM' } }));
    expect((await storedLines())[1]).toMatchObject({ lineNumber: 2, roundedValue: null });
  });

  it('#1500 TC10 gives every output what it is expected to bring in', async () => {
    const { recipeVersionId } = await publish();
    await release(await saveOrder(recipeVersionId));
    expect(await storedOutputs()).toMatchObject([
      { outputNumber: 1, role: 'main', expectedValue: '985.000000', expectedUnit: 'KGM' },
    ]);
  });

  it('#1500 refuses an order whose needed-by date has passed at the branch', async () => {
    const { recipeVersionId } = await publish();
    const late = await saveOrder(recipeVersionId, { neededBy: '2027-01-09' });
    expect(await refusalOf(release(late))).toMatchObject({ code: 'order_needed_by_passed' });
    const today = await saveOrder(recipeVersionId, { neededBy: TODAY });
    expect(await release(today)).toMatchObject({ ['data']: { status: 'released' } });
  });

  it('#1500 refuses a place and an item that were switched off since the order was saved', async () => {
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId);
    const { lookupPlaces, lookupItems } = wired.ports;
    const closedPlace: ProductionPorts = {
      ...wired.ports,
      lookupPlaces: async (tx, ids) => {
        const found = await lookupPlaces(tx, ids);
        return new Map([...found].map(([id, place]) => [id, { ...place, active: false }]));
      },
    };
    expect(await refusalOf(release(body, closedPlace))).toMatchObject({
      code: 'order_place_not_production',
    });
    const oldFiller: ProductionPorts = {
      ...wired.ports,
      lookupItems: async (tx, ids) =>
        new Map(await lookupItems(tx, ids)).set(items.filler.id, {
          ...items.filler,
          active: false,
        }),
    };
    expect(await refusalOf(release(body, oldFiller))).toMatchObject({
      code: 'order_item_inactive',
      fields: [{ message: expect.stringContaining(items.filler.id) }],
    });
    await expectNothingReleased(recipeVersionId);
  });

  it('#1500 says that the company has no number series for orders', async () => {
    await database.reset();
    wired = await wiredToInventory({ hasOrderSeries: false });
    const { recipeVersionId } = await publish();
    expect(await refusalOf(release(await saveOrder(recipeVersionId)))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'number' }],
    });
    expect(await storedRequests()).toEqual([]);
  });

  it('#1500 refuses a number that another order has', async () => {
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId);
    const { orderId: other } = await saveOrder(recipeVersionId);
    await asPlanner((tx) =>
      tx
        .update(productionOrder)
        .set({ status: 'cancelled', number: 'PO-00001' })
        .where(eq(productionOrder.id, other)),
    );
    expect(await refusalOf(release(body))).toMatchObject({ code: 'number_taken' });
    expect(await storedRequests()).toEqual([]);
  });

  it('#1500 refuses a quantity that leaves nothing of a line', async () => {
    const trace = { value: '0.000001', unit: 'KGM' };
    const lines = [{ itemId: items.binder.id, quantity: trace, tolerance }];
    const baseBatch = { value: '10000', unit: 'KGM' };
    const { recipeVersionId } = await publish({ ...byQuantity, baseBatch, lines });
    const body = await saveOrder(recipeVersionId, { quantity: trace });
    expect(await refusalOf(release(body))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ message: expect.stringContaining('line 1') }],
    });
  });

  it('#1500 needs the right to request stock too', async () => {
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId);
    const withoutInventory = requestBy(author(), ALL_KEYS);
    await expect(orders(wired.ports).release(withoutInventory, body)).rejects.toThrow(
      'inventory.material-request.save',
    );
    await expectNothingReleased(recipeVersionId);
  });
});

describe('releasing an order that is packed', () => {
  it('#1500 TC9 copies the newest recipe by quantity of the packed item, and does not request what it makes', async () => {
    const { recipeId, recipeVersionId: packedVersionId } = await publish(packedRecipe());
    const inPercent = { itemId: items.packed.id, percentage: '100', tolerance };
    const recipe = { kind: 'existing', recipeId };
    const { outputs } = packedRecipe();
    await publish({ recipe, batchUnit: 'H87', lines: [inPercent], outputs });
    const { recipeVersionId } = await publish();

    const body = await saveOrder(recipeVersionId, { packedOutputs: [tenPieces] });
    await release(body);
    expect(await storedLines()).toMatchObject([
      { lineNumber: 1, packedOutputNumber: null },
      { lineNumber: 2, packedOutputNumber: null },
      { lineNumber: 3, packedOutputNumber: 2, itemId: items.made.id, roundedValue: '5.000000' },
      { lineNumber: 4, packedOutputNumber: 2, itemId: items.filler.id, stage: 'Pack' },
    ]);
    expect(await storedOutputs()).toMatchObject([
      { outputNumber: 1, role: 'main', packedRecipeVersionId: null },
      {
        outputNumber: 2,
        role: 'packed',
        expectedValue: '10.000000',
        expectedUnit: 'H87',
        packedRecipeVersionId: packedVersionId,
      },
    ]);
    expect(await storedRequests()).toMatchObject([
      {
        lines: [
          { item: { id: items.binder.id }, requested: { value: '606' } },
          { item: { id: items.filler.id }, requested: { value: '414.1' } },
        ],
      },
    ]);
  });

  it('#1500 TC9 refuses a packed item without a recipe, and one whose recipe does not use the item made', async () => {
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId, { packedOutputs: [tenPieces] });
    expect(await refusalOf(release(body))).toMatchObject({
      code: 'order_packed_recipe_missing',
      fields: [{ message: expect.stringContaining(items.packed.id) }],
    });
    const [, filler] = packedRecipe().lines;
    await publish(packedRecipe({ lines: [filler] }));
    expect(await refusalOf(release(body))).toMatchObject({
      code: 'order_packed_recipe_unrelated',
    });
  });

  it('#1500 refuses a packed recipe that is not for a count of pieces', async () => {
    const { quantity } = tenPieces;
    const expected = { kind: 'quantity', quantity };
    const outputs = [{ role: 'main', itemId: items.packed.id, expected }];
    await publish(packedRecipe({ baseBatch: { value: '5', unit: 'KGM' }, outputs }));
    const { recipeVersionId } = await publish();
    const body = await saveOrder(recipeVersionId, { packedOutputs: [tenPieces] });
    expect(await refusalOf(release(body))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ message: expect.stringContaining('KGM') }],
    });
  });

  it('#1500 requests the item it makes where its own recipe puts it in, and nothing of a linked line', async () => {
    const own = { itemId: items.made.id, quantity: { value: '1', unit: 'KGM' }, tolerance };
    const linked = {
      itemId: items.liquid.id,
      quantity: { value: '2', unit: 'KGM' },
      tolerance,
      linkAttributeKey: 'density',
      linkRule: 'divide',
    };
    const { recipeId, recipeVersionId } = await publish({ ...byQuantity, lines: [own, linked] });
    await release(await saveOrder(recipeVersionId));
    expect(await storedRequests()).toMatchObject([
      { lines: [{ item: { id: items.made.id }, requested: { value: '101' } }] },
    ]);
    const recipe = { kind: 'existing', recipeId };
    const onlyLinked = await publish({ ...byQuantity, recipe, lines: [linked] });
    const { data: released } = await release(await saveOrder(onlyLinked.recipeVersionId));
    expect(released.materialRequestId).toBeNull();
    expect(await storedRequests()).toHaveLength(1);
  });
});
