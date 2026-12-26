import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { readMovements } from '@loomtiq/inventory';
import { auditEntryProbe } from '@loomtiq/testing';
import { productionOrder } from '../../infra/order-schema';
import {
  floor,
  kilograms,
  operator,
  OPERATOR_KEYS,
  storedDispensings,
  storedLines,
} from './floor-command-fixture';
import { createPlace, inventoryReader, TODAY, wiredToInventory } from './inventory-fixture';
import {
  planner,
  releaseNewOrder,
  saveDraft,
  storedEvents,
  storedOrders,
  type Wired,
} from './order-command-fixture';
import { asPlanner, branchOf } from './order-fixture';
import { author, items, orders, otherBranch, refusalOf, requestBy } from './recipe-command-fixture';
import { database, home, otherTenant } from './recipe-fixture';
import { bring, issue, putDown, releaseWithHeldStock, stockAt, trackByLot } from './stock-fixture';

const RETURN_KEY = 'inventory.return-production.save';

let wired: Wired;
let storeId: string;

const warehouse = () => requestBy(author(), [...OPERATOR_KEYS, RETURN_KEY]);

/** An order in progress: 163 kg of a lot were brought for it, and 37 kg of them dispensed. */
async function orderWithLeftover() {
  await trackByLot(items.binder.id);
  const lot = { value: '500', lot: { code: 'LOT-1' } };
  const inStore = await putDown(items.binder.id, storeId, lot);
  await releaseNewOrder(wired);
  const order = await onlyOrder();
  await bring(order, { stockKeyId: inStore, value: '163' }, wired.placeId);
  const [atTheLine] = await stockAt(wired.placeId);
  const [binderLine, fillerLine] = await storedLines();
  if (atTheLine === undefined || binderLine === undefined || fillerLine === undefined) {
    throw new Error('the lot was not brought to the line');
  }
  const { stockKeyId } = atTheLine;
  await floor(wired.ports).dispense(operator(), {
    commandId: uuidv7(),
    businessDate: TODAY,
    orderLineId: binderLine.id,
    stockKeyId,
    quantity: kilograms('37'),
  });
  const body = (change: object = {}) => ({
    commandId: uuidv7(),
    businessDate: TODAY,
    orderId: order.id,
    orderLineId: binderLine.id,
    from: { kind: 'stock', stockKeyId },
    quantity: kilograms('126'),
    toLocationId: storeId,
    ...change,
  });
  return { order, stockKeyId, inStore, fillerLine, body };
}

async function onlyOrder() {
  const [order] = await storedOrders();
  if (order === undefined) {
    throw new Error('there is no order');
  }
  return order;
}

const giveBack = (body: object) => floor(wired.ports).returnLeftover(warehouse(), body);

const onHandAt = async (placeId: string) =>
  (await stockAt(placeId)).map(({ onHand }) => onHand.value);

const returnsPosted = async () =>
  (await readMovements(inventoryReader(), {})).rows.filter(
    ({ movementType }) => movementType === 'return_production',
  );

const setStatus = (status: string) => asPlanner((tx) => tx.update(productionOrder).set({ status }));

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
  storeId = await createPlace('storage', 'STORE-1');
});

describe('returning what was brought and not used', () => {
  it('#1506 TC1 puts it back at the store place, with the order as its source document', async () => {
    const { order, body } = await orderWithLeftover();
    const sent = body();
    const { data: returned } = await giveBack(sent);
    expect(returned).toEqual({
      commandId: sent.commandId,
      orderId: order.id,
      status: 'in_progress',
      movementIds: [expect.any(String)],
    });
    expect(await onHandAt(wired.placeId)).toEqual([]);
    expect(await onHandAt(storeId)).toEqual(['463']);
    expect(await returnsPosted()).toMatchObject([
      {
        movementId: returned.movementIds[0],
        sourceDocument: { type: 'production_order', id: order.id, code: 'PO-00001' },
      },
    ]);
  });

  it('#1506 changes neither the dispensed total nor the order', async () => {
    const { body } = await orderWithLeftover();
    const before = [await storedDispensings(), await storedOrders(), await storedEvents()];
    await giveBack(body());
    expect([await storedDispensings(), await storedOrders(), await storedEvents()]).toEqual(before);
  });

  it('#1506 audits what went back under the line', async () => {
    const { body } = await orderWithLeftover();
    const sent = body();
    const { data: returned } = await giveBack(sent);
    const audits = await asPlanner((tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entityId, sent.orderLineId)),
    );
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fieldName: 'returned_value', afterValue: '126' }),
        expect.objectContaining({
          fieldName: 'return_movement_id',
          afterValue: returned.movementIds[0],
        }),
      ]),
    );
  });

  it('#1506 TC2 is accepted for a completed order, and refused for the rest', async () => {
    const { body } = await orderWithLeftover();
    for (const status of ['released', 'closed', 'cancelled']) {
      await setStatus(status);
      expect(await refusalOf(giveBack(body()))).toMatchObject({
        code: 'order_step_not_allowed',
        fields: [{ field: 'orderId', message: expect.stringContaining(status) }],
      });
    }
    await setStatus('completed');
    expect((await giveBack(body())).data).toMatchObject({ status: 'completed' });
  });

  it('#1506 TC3 refuses more than was brought and not used, and names both figures', async () => {
    const { stockKeyId, inStore, body } = await orderWithLeftover();
    await bring(null, { stockKeyId: inStore, value: '200' }, wired.placeId);
    expect(await onHandAt(wired.placeId)).toEqual(['326']);
    expect(await refusalOf(giveBack(body({ quantity: kilograms('126.001') })))).toMatchObject({
      code: 'order_leftover_too_much',
      fields: [
        { field: 'quantity', message: expect.stringContaining('126.001 KGM against 126 KGM') },
      ],
    });
    await giveBack(body({ quantity: { value: '100000', unit: 'GRM' } }));
    const again = body({ from: { kind: 'stock', stockKeyId }, quantity: kilograms('26.001') });
    expect(await refusalOf(giveBack(again))).toMatchObject({ code: 'order_leftover_too_much' });
    await giveBack(body({ quantity: kilograms('26') }));
  });

  it('#1506 counts what a store issued against the request of the order', async () => {
    const { toIssue } = await releaseWithHeldStock(wired);
    const { id: orderId } = await onlyOrder();
    await issue(toIssue, { requestIssued: async () => {} });
    await setStatus('in_progress');
    const [atTheLine] = await stockAt(wired.placeId);
    const binderLineId = (await storedLines())[0]?.id;
    const body = (value: string) => ({
      commandId: uuidv7(),
      businessDate: TODAY,
      orderId,
      orderLineId: binderLineId,
      from: { kind: 'stock', stockKeyId: atTheLine?.stockKeyId },
      quantity: kilograms(value),
      toLocationId: storeId,
    });
    expect(await refusalOf(giveBack(body('40.001')))).toMatchObject({
      code: 'order_leftover_too_much',
    });
    await giveBack(body('40'));
    expect(await onHandAt(storeId)).toEqual(['40']);
  });

  it('#1506 TC4 posts once when it is sent again', async () => {
    const { body } = await orderWithLeftover();
    const sent = body({ quantity: kilograms('20') });
    const first = await giveBack(sent);
    expect(await giveBack(sent)).toEqual(first);
    expect(await returnsPosted()).toHaveLength(1);
  });

  it('#1506 refuses stock of another item than the line', async () => {
    const { fillerLine, body } = await orderWithLeftover();
    expect(await refusalOf(giveBack(body({ orderLineId: fillerLine.id })))).toMatchObject({
      code: 'order_line_stock_mismatch',
      fields: [{ field: 'from.stockKeyId' }],
    });
  });

  it('#1506 refuses a line of another order', async () => {
    const { order, body } = await orderWithLeftover();
    const { recipeVersionId } = order;
    const draft = await saveDraft(wired, { recipeVersionId });
    await orders(wired.ports).release(planner(), draft);
    const ofOther = (await storedLines()).find(({ orderId }) => orderId === draft.orderId);
    expect(await refusalOf(giveBack(body({ orderLineId: ofOther?.id })))).toMatchObject({
      code: 'order_line_not_found',
      fields: [{ field: 'orderLineId' }],
    });
  });

  it('#1506 refuses stock that is not at the production place', async () => {
    const { inStore, body } = await orderWithLeftover();
    const fromStore = body({ from: { kind: 'stock', stockKeyId: inStore } });
    expect(await refusalOf(giveBack(fromStore))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'from.stockKeyId' }],
    });
  });

  it('#1506 TC5 takes the right to dispense, with the one of inventory', async () => {
    const { body } = await orderWithLeftover();
    const keys = ['production.dispensing.save', RETURN_KEY];
    await floor(wired.ports).returnLeftover(requestBy(author(), keys), body());
    expect(await returnsPosted()).toHaveLength(1);
  });

  it.each([
    ['no right to dispense', [RETURN_KEY], 'production.dispensing.save'],
    ['no right to return in inventory', ['production.dispensing.save'], RETURN_KEY],
  ])('#1506 TC5 is refused with %s', async (_case, keys, missing) => {
    const { body } = await orderWithLeftover();
    const attempt = floor(wired.ports).returnLeftover(requestBy(author(), keys), body());
    await expect(attempt).rejects.toThrow(missing);
    expect(await returnsPosted()).toEqual([]);
  });

  it.each([
    ['another tenant', () => [otherTenant().users.corporate, branchOf(otherTenant())] as const],
    ['another branch', () => [author(), otherBranch()] as const],
  ])('#1506 TC5 does not find the order from %s', async (_case, caller) => {
    const { body } = await orderWithLeftover();
    const [user, branchId] = caller();
    const request = requestBy(user, [...OPERATOR_KEYS, RETURN_KEY], branchId);
    expect(await refusalOf(floor(wired.ports).returnLeftover(request, body()))).toMatchObject({
      code: 'order_not_found',
    });
  });
});

describe('returning a handling unit', () => {
  /** A drum of 200 kg brought whole for the order, and the body that returns it. */
  async function drumAtTheLine() {
    await trackByLot(items.binder.id, { inDrums: true });
    const drum = { typeKey: 'type_drum', code: 'DRUM-1' };
    const inDrum = { value: '200', lot: { code: 'LOT-1' }, handlingUnit: drum };
    await putDown(items.binder.id, storeId, inDrum);
    const handlingUnitId = (await stockAt(storeId))[0]?.handlingUnit?.id ?? '';
    await releaseNewOrder(wired);
    const order = await onlyOrder();
    await bring(order, { handlingUnitId }, wired.placeId);
    await setStatus('in_progress');
    const [binderLine, fillerLine] = await storedLines();
    const body = (change: object = {}) => ({
      commandId: uuidv7(),
      businessDate: TODAY,
      orderId: order.id,
      orderLineId: binderLine?.id,
      from: { kind: 'handling_unit', handlingUnitId },
      quantity: kilograms('200'),
      toLocationId: storeId,
      ...change,
    });
    return { order, fillerLine, handlingUnitId, body };
  }

  const expectDrumStayed = async () => {
    expect(await onHandAt(wired.placeId)).toEqual(['200']);
    expect(await returnsPosted()).toEqual([]);
  };

  it('#1506 TC1 takes it back whole, with the order as its source document', async () => {
    const { order, body } = await drumAtTheLine();
    await giveBack(body());
    expect(await stockAt(storeId)).toMatchObject([
      { onHand: { value: '200' }, handlingUnit: { code: 'DRUM-1' } },
    ]);
    expect(await returnsPosted()).toMatchObject([
      { sourceDocument: { type: 'production_order', id: order.id } },
    ]);
  });

  it('#1506 refuses another quantity than it holds, and leaves it where it is', async () => {
    const { body } = await drumAtTheLine();
    expect(await refusalOf(giveBack(body({ quantity: kilograms('150') })))).toMatchObject({
      code: 'order_leftover_unit_mismatch',
      fields: [{ field: 'quantity', message: expect.stringContaining('150 KGM against 200 KGM') }],
    });
    await expectDrumStayed();
  });

  it('#1506 refuses it for a line of another item, and leaves it where it is', async () => {
    const { fillerLine, body } = await drumAtTheLine();
    expect(await refusalOf(giveBack(body({ orderLineId: fillerLine?.id })))).toMatchObject({
      code: 'order_line_stock_mismatch',
      fields: [{ field: 'from.handlingUnitId' }],
    });
    await expectDrumStayed();
  });

  it('#1506 TC3 refuses one that was not brought for the order', async () => {
    const { handlingUnitId, body } = await drumAtTheLine();
    await giveBack(body());
    await bring(null, { handlingUnitId }, wired.placeId);
    expect(await refusalOf(giveBack(body()))).toMatchObject({
      code: 'order_leftover_too_much',
      fields: [{ field: 'quantity', message: expect.stringContaining('200 KGM against 0 KGM') }],
    });
    expect(await onHandAt(wired.placeId)).toEqual(['200']);
  });

  it('#1506 refuses one that is not at the production place', async () => {
    const { body } = await drumAtTheLine();
    await giveBack(body());
    expect(await refusalOf(giveBack(body()))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'from.handlingUnitId', message: expect.stringContaining('DRUM-1') }],
    });
  });

  it('#1506 asks to try again when it was moved after it was looked up', async () => {
    const { handlingUnitId, body } = await drumAtTheLine();
    const unit = { id: handlingUnitId, code: 'DRUM-1', branchId: branchOf(home()) };
    const asBefore = { ...unit, placeId: wired.placeId, stockKeyIds: [uuidv7()] };
    const lookupHandlingUnits = async () => new Map([[handlingUnitId, asBefore]]);
    const attempt = floor({ ...wired.ports, lookupHandlingUnits }).returnLeftover(
      warehouse(),
      body(),
    );
    expect(await refusalOf(attempt)).toMatchObject({ code: 'write_conflict_retry' });
    await expectDrumStayed();
  });

  it('#1506 refuses one that nobody knows', async () => {
    const { body } = await drumAtTheLine();
    const unknown = body({ from: { kind: 'handling_unit', handlingUnitId: uuidv7() } });
    expect(await refusalOf(giveBack(unknown))).toMatchObject({
      fields: [{ field: 'from.handlingUnitId' }],
    });
  });
});
