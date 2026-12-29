import { uuidv7 } from '@loomtiq/db';
import {
  issueHandlingUnitsToProductionCommand,
  readMovements,
  transferHandlingUnitsCommand,
} from '@loomtiq/inventory';
import type { ProductionPorts, StockRecord } from '../../index';
import {
  floor,
  kilograms,
  operator,
  OPERATOR_KEYS,
  storedDispensings,
  storedLines,
} from './floor-command-fixture';
import { insertDeviation } from './floor-fixture';
import {
  createPlace,
  inventoryPorts,
  inventoryReader,
  runInInventory,
  storedRequests,
  TODAY,
  wiredToInventory,
} from './inventory-fixture';
import { releaseNewOrder, storedEvents, storedOrders, type Wired } from './order-command-fixture';
import { asPlanner, branchOf, insertOrderLine } from './order-fixture';
import { colleague, items, refusalOf, requestBy } from './recipe-command-fixture';
import { database, home } from './recipe-fixture';
import { allocate, bring, issue, putDown, stockAt, trackByLot } from './stock-fixture';

const ISSUING_KEYS = [...OPERATOR_KEYS, 'inventory.issue-production.save'];

let wired: Wired;
let storeId: string;

/** Somebody at the line who may also take stock from the store. */
const dispense = (body: object, ports: ProductionPorts = wired.ports) =>
  floor(ports).dispense(requestBy(colleague(), ISSUING_KEYS), body);

/** A released order whose first line asks for 600 kg of the binder, 594 to 606, and stock of it in the store. */
async function orderWithStockInStore({
  isHeld = false,
  ...stock
}: { value?: string; status?: string; drum?: string; isHeld?: boolean } = {}) {
  const { value = '650', status, drum } = stock;
  await trackByLot(items.binder.id, { inDrums: drum !== undefined });
  const stockKeyId = await putDown(items.binder.id, storeId, {
    value,
    lot: { code: 'LOT-1' },
    ...(status !== undefined && { status }),
    ...(drum !== undefined && { handlingUnit: { code: drum, typeKey: 'type_drum' } }),
  });
  const { body, request } = await releaseNewOrder(wired);
  const reservationIds = isHeld ? await allocate(request.lines.map(({ lineId }) => lineId)) : [];
  const [binderLine] = await storedLines();
  const take = (taken: string, change: object = {}) => ({
    commandId: uuidv7(),
    businessDate: TODAY,
    orderLineId: binderLine?.id,
    stockKeyId,
    quantity: kilograms(taken),
    ...change,
  });
  return { orderId: body.orderId, request, reservationIds, stockKeyId, take };
}

const onHandAt = async (placeId: string) =>
  (await stockAt(placeId)).map(({ onHand }) => onHand.value);

/** The movements named, in the order they are named. */
async function postedAs(movementIds: readonly string[]) {
  const { rows } = await readMovements(inventoryReader(), {});
  return movementIds.map((id) => {
    const { movementType, sourceDocument } = rows.find(({ movementId }) => movementId === id) ?? {};
    return [movementType, sourceDocument?.type];
  });
}

const issuedOfFirstLine = async () => (await storedRequests())[0]?.lines[0]?.issued.value;

/**
 * Stores an extra line for 25 kg of the binder, which the request asks for too, and gives its id. No
 * command adds one for an item of the recipe since #2140, but an older order can still have it.
 */
const storeOlderExtraLine = (orderId: string): Promise<string> =>
  asPlanner((tx) =>
    insertOrderLine(tx, home(), {
      orderId,
      lineNumber: 3,
      itemId: items.binder.id,
      exactValue: '25',
      roundedValue: '25',
      underPercent: '100',
      overPercent: '0',
      isExtra: true,
      extraReasonCode: 'reason_a',
    }),
  );

const AGAINST_REQUEST = ['issue_production', 'material_request'];
const TO_ORDER = ['issue_production', 'production_order'];
const CONSUMED = ['production', 'production_order'];

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
  storeId = await createPlace('storage', 'STORE-1');
});

/** Everything is still in the store, and the order did not start. */
async function expectNothingPosted(onHand = '650') {
  expect(await onHandAt(storeId)).toEqual([onHand]);
  expect(await onHandAt(wired.placeId)).toEqual([]);
  expect(await storedDispensings()).toEqual([]);
  expect(await issuedOfFirstLine()).toBe('0');
  expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
}

/** The request holds 606 kg, the upper limit of the line at its release. This lets 650 be dispensed. */
async function heldOrderWithAcceptedLimit() {
  const taken = await orderWithStockInStore({ isHeld: true });
  const [binderLine] = await storedLines();
  const accepted = { orderId: taken.orderId, orderLineId: binderLine?.id, limitValue: '650' };
  await asPlanner((tx) => insertDeviation(tx, home(), accepted));
  return taken;
}

describe('dispensing loose stock that is still in the store', () => {
  it('#1505 TC1 issues what the request holds against the request, then consumes it', async () => {
    const { orderId, take } = await orderWithStockInStore({ isHeld: true });
    const { data: dispensed } = await dispense(take('36.5'));
    expect(dispensed).toMatchObject({
      orderId,
      status: 'in_progress',
      dispensed: kilograms('36.5'),
    });
    expect(await postedAs(dispensed.movementIds)).toEqual([AGAINST_REQUEST, CONSUMED]);
    expect(await onHandAt(storeId)).toEqual(['613.5']);
    expect(await onHandAt(wired.placeId)).toEqual([]);
    expect(await issuedOfFirstLine()).toBe('36.5');
    const [row] = await storedDispensings();
    expect(row).toMatchObject({
      lotId: expect.any(String),
      quantityValue: '36.500000',
      movementId: dispensed.movementIds[1],
    });
  });

  it('#1505 TC1 starts the order once, with the issue against its request', async () => {
    const { take } = await orderWithStockInStore({ isHeld: true });
    const { data: first } = await dispense(take('10'));
    await dispense(take('10'));
    expect(await storedOrders()).toMatchObject([{ status: 'in_progress', version: 3 }]);
    expect((await storedEvents()).slice(2)).toMatchObject([
      { toStatus: 'in_progress', reason: 'first_issue', movementId: first.movementIds[0] },
    ]);
  });

  it('#1505 TC1 issues what the request does not hold straight to the order', async () => {
    const { take } = await heldOrderWithAcceptedLimit();
    const { data: dispensed } = await dispense(take('640'));
    expect(await postedAs(dispensed.movementIds)).toEqual([AGAINST_REQUEST, TO_ORDER, CONSUMED]);
    expect(await issuedOfFirstLine()).toBe('606');
    expect(await onHandAt(storeId)).toEqual(['10']);
    expect(await onHandAt(wired.placeId)).toEqual([]);
    expect(await storedDispensings()).toMatchObject([{ quantityValue: '640.000000' }]);
  });

  it('#1505 TC2 issues a lot that the request did not reserve to the order, which starts it', async () => {
    const { take } = await orderWithStockInStore();
    const { data: dispensed } = await dispense(take('36.5'));
    expect(await postedAs(dispensed.movementIds)).toEqual([TO_ORDER, CONSUMED]);
    expect(await issuedOfFirstLine()).toBe('0');
    expect(await onHandAt(storeId)).toEqual(['613.5']);
    expect(await onHandAt(wired.placeId)).toEqual([]);
    expect((await storedEvents()).slice(2)).toMatchObject([
      { reason: 'first_dispensing', movementId: dispensed.movementIds[1] },
    ]);
  });

  it('#1505 TC2 consumes only what it issued when some lies at the line already', async () => {
    const { stockKeyId, take } = await orderWithStockInStore();
    await bring(null, { stockKeyId, value: '50' }, wired.placeId);
    await dispense(take('36.5'));
    expect(await onHandAt(storeId)).toEqual(['563.5']);
    expect(await onHandAt(wired.placeId)).toEqual(['50']);
  });

  it('#1505 TC4 refuses stock on hold, with nothing posted', async () => {
    const { take } = await orderWithStockInStore({ status: 'quality_hold' });
    expect(await refusalOf(dispense(take('10')))).toMatchObject({ code: 'order_stock_held' });
    await expectNothingPosted();
  });

  it('#1505 TC4 refuses an expired lot as invalid input, with nothing posted', async () => {
    const { take } = await orderWithStockInStore();
    const expired: ProductionPorts = {
      ...wired.ports,
      lookupStock: async (tx, ids) => {
        const found = await wired.ports.lookupStock(tx, ids);
        const onItsLastDay = (stock: StockRecord) => ({ ...stock, expiresOn: '2027-01-09' });
        return new Map([...found].map(([id, stock]) => [id, onItsLastDay(stock)]));
      },
    };
    const attempt = dispense(take('10'), expired);
    await expect(attempt).rejects.toMatchObject({ code: 'WRITE-001' });
    expect(await refusalOf(attempt)).toMatchObject({ code: 'stock_expired' });
    await expectNothingPosted();
  });

  it('#1505 TC4 takes back both issues when the consumption fails', async () => {
    const { take } = await heldOrderWithAcceptedLimit();
    const failing: ProductionPorts = {
      ...wired.ports,
      reportProduction: async () => {
        throw new Error('the connection was lost');
      },
    };
    await expect(dispense(take('640'), failing)).rejects.toThrow('the connection was lost');
    await expectNothingPosted();
  });

  it('#1929 TC1 TC4 shows at the quantity that the store has no more, and takes back the issue against the request', async () => {
    const { take } = await orderWithStockInStore({ value: '100', isHeld: true });
    expect(await refusalOf(dispense(take('100.5')))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'quantity', message: expect.stringContaining('unreserved') }],
    });
    await expectNothingPosted('100');
  });

  it('#1929 TC3 shows at the stock that nothing is issued from its place', async () => {
    const { take } = await orderWithStockInStore();
    const otherLineId = await createPlace('production', 'LINE-2');
    const elsewhere = await putDown(items.binder.id, otherLineId, {
      value: '50',
      lot: { code: 'LOT-2' },
    });
    expect(await refusalOf(dispense(take('10', { stockKeyId: elsewhere })))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'stockKeyId' }],
    });
    expect(await onHandAt(otherLineId)).toEqual(['50']);
    await expectNothingPosted();
  });

  it('#1505 TC5 posts once when the same dispensing is sent again', async () => {
    const { take } = await heldOrderWithAcceptedLimit();
    const body = take('640');
    const first = await dispense(body);
    expect(await dispense(body)).toEqual(first);
    expect(await onHandAt(storeId)).toEqual(['10']);
    expect(await storedDispensings()).toHaveLength(1);
  });

  it('#1505 TC6 issues the stock of an extra line to the order', async () => {
    const { orderId, take } = await orderWithStockInStore();
    const orderLineId = await storeOlderExtraLine(orderId);
    const { data: dispensed } = await dispense(take('25', { orderLineId }));
    expect(await postedAs(dispensed.movementIds)).toEqual([TO_ORDER, CONSUMED]);
    expect(await issuedOfFirstLine()).toBe('0');
  });

  it('#1505 TC6 leaves what the request holds alone for an extra line', async () => {
    const { orderId, take } = await orderWithStockInStore({ isHeld: true });
    const orderLineId = await storeOlderExtraLine(orderId);
    const { data: dispensed } = await dispense(take('25', { orderLineId }));
    expect(await postedAs(dispensed.movementIds)).toEqual([TO_ORDER, CONSUMED]);
    expect(await issuedOfFirstLine()).toBe('0');
  });

  it('#1505 TC6 refuses an extra line stock that only the request has', async () => {
    const { orderId, take } = await orderWithStockInStore({ value: '610', isHeld: true });
    const orderLineId = await storeOlderExtraLine(orderId);
    expect(await refusalOf(dispense(take('25', { orderLineId })))).toMatchObject({
      fields: [{ field: 'quantity' }],
    });
    await expectNothingPosted('610');
  });

  it('#1505 fills the request with the last dispensing, which closes it', async () => {
    const fillerKeyId = await putDown(items.filler.id, storeId, { value: '700' });
    const { take } = await orderWithStockInStore({ isHeld: true });
    const [, fillerLine] = await storedLines();
    await dispense(take('606'));
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
    const last = take('404', { orderLineId: fillerLine?.id, stockKeyId: fillerKeyId });
    const { data: dispensed } = await dispense(last);
    expect(await postedAs(dispensed.movementIds)).toEqual([AGAINST_REQUEST, CONSUMED]);
    expect(await storedRequests()).toMatchObject([{ state: 'closed' }]);
    expect(await storedDispensings()).toHaveLength(2);
  });

  it.each([true, false])(
    '#1505 issues the quantity as it was typed (held for the request: %s)',
    async (isHeld) => {
      const { take } = await orderWithStockInStore({ isHeld });
      const quantity = { value: '12500.5', unit: 'GRM' };
      const issued: unknown[] = [];
      const listening: ProductionPorts = {
        ...wired.ports,
        issueAgainstRequest: (call) => {
          issued.push(call.command.lines[0]?.quantity);
          return wired.ports.issueAgainstRequest(call);
        },
        issueToProduction: (call) => {
          issued.push(call.command.lines[0]?.quantity);
          return wired.ports.issueToProduction(call);
        },
      };
      await dispense(take('1', { quantity }), listening);
      expect(issued).toEqual([quantity]);
      expect(await onHandAt(storeId)).toEqual(['637.4995']);
    },
  );

  it('#1505 lets a store issue from the same hold at the same time', async () => {
    const { request, reservationIds, take } = await orderWithStockInStore({ isHeld: true });
    const { materialRequestId } = request;
    const [reservationId = ''] = reservationIds;
    await Promise.all([
      dispense(take('100')),
      issue({ materialRequestId, reservationId, value: '40' }),
      dispense(take('60')),
    ]);
    expect(await issuedOfFirstLine()).toBe('200');
    expect(await onHandAt(storeId)).toEqual(['450']);
    expect(await onHandAt(wired.placeId)).toEqual(['40']);
  });

  it('#1505 needs the right to issue for stock in the store', async () => {
    const { take } = await orderWithStockInStore();
    const attempt = floor(wired.ports).dispense(operator(), take('10'));
    await expect(attempt).rejects.toThrow('inventory.issue-production.save');
    await expectNothingPosted();
  });

  it('#1505 needs no right to issue for stock at the line', async () => {
    const { stockKeyId, take } = await orderWithStockInStore();
    await bring(null, { stockKeyId, value: '50' }, wired.placeId);
    const [atTheLine] = await stockAt(wired.placeId);
    const fromTheLine = take('10', { stockKeyId: atTheLine?.stockKeyId });
    const { data: dispensed } = await floor(wired.ports).dispense(operator(), fromTheLine);
    expect(dispensed.movementIds).toHaveLength(1);
  });
});

describe('dispensing from a drum that is still in the store', () => {
  it('#1505 TC3 issues the drum whole against the request and consumes only what was dispensed', async () => {
    const { take } = await orderWithStockInStore({ value: '200', drum: 'DRUM-1' });
    const { data: dispensed } = await dispense(take('36.5'));
    expect(await postedAs(dispensed.movementIds)).toEqual([AGAINST_REQUEST, CONSUMED]);
    expect(await onHandAt(storeId)).toEqual([]);
    expect(await issuedOfFirstLine()).toBe('200');
    const atTheLine = await stockAt(wired.placeId);
    expect(atTheLine).toMatchObject([
      { onHand: { value: '163.5' }, handlingUnit: { code: 'DRUM-1' } },
    ]);
    const { data: next } = await dispense(take('3.5', { stockKeyId: atTheLine[0]?.stockKeyId }));
    expect(await postedAs(next.movementIds)).toEqual([CONSUMED]);
    expect(await onHandAt(wired.placeId)).toEqual(['160']);
  });

  it('#1505 TC3 issues a drum to the order once the request has its quantity', async () => {
    const { take } = await orderWithStockInStore({ value: '606', drum: 'DRUM-1' });
    const second = await putDown(items.binder.id, storeId, {
      value: '200',
      lot: { code: 'LOT-1' },
      handlingUnit: { code: 'DRUM-2', typeKey: 'type_drum' },
    });
    await dispense(take('1'));
    const { data: dispensed } = await dispense(take('2', { stockKeyId: second }));
    expect(await postedAs(dispensed.movementIds)).toEqual([TO_ORDER, CONSUMED]);
    expect(await issuedOfFirstLine()).toBe('606');
  });

  it('#1505 TC3 issues a unit that holds other stock too to the order', async () => {
    const { take } = await orderWithStockInStore({ value: '200', drum: 'DRUM-1' });
    const mixed: ProductionPorts = {
      ...wired.ports,
      lookupHandlingUnits: async (tx, ids) => {
        const found = await wired.ports.lookupHandlingUnits(tx, ids);
        return new Map(
          [...found].map(([id, unit]) => [
            id,
            { ...unit, stockKeyIds: [...unit.stockKeyIds, uuidv7()] },
          ]),
        );
      },
    };
    const { data: dispensed } = await dispense(take('10'), mixed);
    expect(await postedAs(dispensed.movementIds)).toEqual([TO_ORDER, CONSUMED]);
  });

  it('#1505 TC4 leaves the drum in the store when it holds less than was dispensed', async () => {
    const { take } = await orderWithStockInStore({ value: '200', drum: 'DRUM-1' });
    expect(await refusalOf(dispense(take('200.5')))).toMatchObject({
      fields: [{ field: 'quantity' }],
    });
    await expectNothingPosted('200');
  });

  it('#1505 TC6 issues a drum for an extra line to the order, whatever the request asks for', async () => {
    const { orderId, take } = await orderWithStockInStore({ value: '200', drum: 'DRUM-1' });
    const orderLineId = await storeOlderExtraLine(orderId);
    const { data: dispensed } = await dispense(take('25', { orderLineId }));
    expect(await postedAs(dispensed.movementIds)).toEqual([TO_ORDER, CONSUMED]);
    expect(await issuedOfFirstLine()).toBe('0');
  });

  it.each([
    ['to another store', () => createPlace('storage', 'STORE-2')],
    ['to the line', () => Promise.resolve(wired.placeId)],
  ])(
    '#1505 asks to try again when the drum was moved %s after it was looked up',
    async (_case, placeOf) => {
      const { take } = await orderWithStockInStore({ value: '200', drum: 'DRUM-1' });
      const [drum] = await stockAt(storeId);
      const handlingUnitId = drum?.handlingUnit?.id ?? '';
      const otherPlaceId = await placeOf();
      const factory = { branchId: branchOf(home()), ports: inventoryPorts };
      const movedAfterLookup: ProductionPorts = {
        ...wired.ports,
        lookupStock: async (tx, ids) => {
          const found = await wired.ports.lookupStock(tx, ids);
          await runInInventory(
            otherPlaceId === wired.placeId
              ? issueHandlingUnitsToProductionCommand(factory)
              : transferHandlingUnitsCommand(factory),
            { businessDate: TODAY, lines: [{ handlingUnitId, toLocationId: otherPlaceId }] },
          );
          return found;
        },
      };
      expect(await refusalOf(dispense(take('10'), movedAfterLookup))).toMatchObject({
        code: 'write_conflict_retry',
      });
      expect(await onHandAt(otherPlaceId)).toEqual(['200']);
      expect(await storedDispensings()).toEqual([]);
    },
  );
});
