import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { readMovements } from '@loomtiq/inventory';
import { auditEntryProbe } from '@loomtiq/testing';
import { FloorController } from '../../api/floor.controller';
import { productionOrderDispensing } from '../../infra/floor-schema';
import { productionOrder, productionOrderLine } from '../../infra/order-schema';
import type { ProductionPorts, StockRecord } from '../../index';
import { insertDeviation, insertDispensing } from './floor-fixture';
import { inventoryReader, TODAY, wiredToInventory } from './inventory-fixture';
import {
  planner,
  releaseNewOrder,
  storedEvents,
  storedOrders,
  type Wired,
} from './order-command-fixture';
import { asPlanner } from './order-fixture';
import {
  author,
  catalogue,
  colleague,
  items,
  otherBranch,
  refusalOf,
  requestBy,
} from './recipe-command-fixture';
import { database, home } from './recipe-fixture';
import { putDown, stockAt, trackByLot } from './stock-fixture';

/** What a person at the line may do. */
const OPERATOR_KEYS = ['production.dispensing.save', 'inventory.production.save'];

let wired: Wired;

const floor = (ports: ProductionPorts = wired.ports) =>
  new FloorController({ db: database.app, catalogue, resolver: database.resolver, ports });

const operator = () => requestBy(colleague(), OPERATOR_KEYS);

const kilograms = (value: string) => ({ value, unit: 'KGM' });

const dispense = (body: object, ports?: ProductionPorts) => floor(ports).dispense(operator(), body);

/** A released order whose first line asks for 600 kg of the binder, at most 606, and a lot of 700 kg at its place. */
async function orderAtTheLine(stock: { status?: string } = {}) {
  await trackByLot(items.binder.id);
  const stockKeyId = await putDown(items.binder.id, wired.placeId, {
    value: '700',
    lot: { code: 'LOT-1' },
    ...stock,
  });
  const { body, request } = await releaseNewOrder(wired);
  const lines = await asPlanner((tx) =>
    tx.select().from(productionOrderLine).orderBy(productionOrderLine.lineNumber),
  );
  const [binderLine, fillerLine] = lines;
  if (binderLine === undefined || fillerLine === undefined) {
    throw new Error('the recipe has two lines');
  }
  const take = (value: string, change: object = {}) => ({
    commandId: uuidv7(),
    businessDate: TODAY,
    orderLineId: binderLine.id,
    stockKeyId,
    quantity: kilograms(value),
    ...change,
  });
  return { orderId: body.orderId, request, binderLine, fillerLine, stockKeyId, take };
}

const storedDispensings = () =>
  asPlanner((tx) =>
    tx.select().from(productionOrderDispensing).orderBy(productionOrderDispensing.id),
  );

const onHandAtTheLine = async () =>
  (await stockAt(wired.placeId)).map(({ onHand }) => onHand.value);

/** The movements posted for an order. */
async function movementsOfOrder() {
  const { rows } = await readMovements(inventoryReader(), {});
  return rows.filter(({ sourceDocument }) => sourceDocument?.type === 'production_order');
}

/** Nothing was taken, and the order did not start. */
async function expectNothingPosted() {
  expect(await onHandAtTheLine()).toEqual(['700']);
  expect(await movementsOfOrder()).toEqual([]);
  expect(await storedDispensings()).toEqual([]);
  expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
}

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
});

describe('dispensing against an order line', () => {
  it('#1504 TC1 consumes the quantity from the lot against the line', async () => {
    const { orderId, binderLine, stockKeyId, take } = await orderAtTheLine();
    const body = take('36.5');
    const { data: dispensed } = await dispense(body);
    const [movementId] = dispensed.movementIds;
    expect(dispensed).toEqual({
      commandId: body.commandId,
      orderId,
      orderLineId: binderLine.id,
      status: 'in_progress',
      movementIds: [expect.any(String)],
      dispensed: kilograms('36.5'),
    });
    expect(await onHandAtTheLine()).toEqual(['663.5']);
    expect(await storedDispensings()).toMatchObject([
      {
        orderId,
        orderLineId: binderLine.id,
        stockKeyId,
        lotId: expect.any(String),
        quantityValue: '36.500000',
        quantityUnit: 'KGM',
        movementId,
        reversesId: null,
        createdBy: colleague().id,
        createdByName: colleague().email,
      },
    ]);
    expect(await movementsOfOrder()).toMatchObject([
      { movementId, movementType: 'production', sourceDocument: { id: orderId, code: 'PO-00001' } },
    ]);
  });

  it('#1504 TC1 starts the order with the first dispensing, and only then', async () => {
    const { take } = await orderAtTheLine();
    const { data: first } = await dispense(take('10'));
    const { data: second } = await dispense(take('5.25'));
    expect(second).toMatchObject({ status: 'in_progress', dispensed: kilograms('15.25') });
    expect(await storedOrders()).toMatchObject([{ status: 'in_progress', version: 3 }]);
    expect(await storedEvents()).toMatchObject([
      { reason: 'saved' },
      { reason: 'released' },
      {
        fromStatus: 'released',
        toStatus: 'in_progress',
        reason: 'first_dispensing',
        movementId: first.movementIds[0],
        createdByName: colleague().email,
      },
    ]);
  });

  it('#1504 TC2 refuses a total above the upper limit, naming both figures', async () => {
    const { take } = await orderAtTheLine();
    expect(await refusalOf(dispense(take('606.001')))).toMatchObject({
      code: 'order_line_above_limit',
      fields: [
        { field: 'quantity', message: expect.stringContaining('606.001 KGM against 606.000 KGM') },
      ],
    });
    await expectNothingPosted();
    await dispense(take('600'));
    expect(await refusalOf(dispense(take('6.001')))).toMatchObject({
      code: 'order_line_above_limit',
    });
    const { data: last } = await dispense(take('6'));
    expect(last.dispensed).toEqual(kilograms('606'));
  });

  it('#1504 TC2 does not count what was reversed', async () => {
    const { orderId, binderLine, take } = await orderAtTheLine();
    await dispense(take('600'));
    const [taken] = await storedDispensings();
    const reversal = {
      reversesId: taken?.id ?? null,
      stockKeyId: taken?.stockKeyId,
      quantityValue: '600',
    };
    await asPlanner((tx) =>
      insertDispensing(tx, home(), { orderId, orderLineId: binderLine.id, ...reversal }),
    );
    const { data: again } = await dispense(take('50'));
    expect(again.dispensed).toEqual(kilograms('50'));
  });

  it('#1504 TC2 judges two at once one after the other, so only one of them fits', async () => {
    const { take } = await orderAtTheLine();
    await dispense(take('1'));
    const both = await Promise.allSettled([dispense(take('350')), dispense(take('340'))]);
    const refused = both.find((outcome) => outcome.status === 'rejected');
    expect(await refusalOf(Promise.reject(refused?.reason))).toMatchObject({
      code: 'order_line_above_limit',
    });
    expect(await storedDispensings()).toHaveLength(2);
  });

  it('#1504 TC3 refuses stock on hold', async () => {
    const { take } = await orderAtTheLine({ status: 'quality_hold' });
    expect(await refusalOf(dispense(take('10')))).toMatchObject({
      code: 'order_stock_held',
      fields: [{ field: 'stockKeyId', message: expect.stringContaining('LOT-1: quality_hold') }],
    });
    await expectNothingPosted();
  });

  it('#1504 TC3 refuses a lot after its last day, and takes it on that day', async () => {
    const { take } = await orderAtTheLine();
    const expiringOn = (expiresOn: string): ProductionPorts => ({
      ...wired.ports,
      lookupStock: async (tx, ids) => {
        const found = await wired.ports.lookupStock(tx, ids);
        return new Map([...found].map(([id, stock]) => [id, { ...stock, expiresOn }]));
      },
    });
    const late = dispense(take('10', { businessDate: '2027-01-09' }), expiringOn('2027-01-09'));
    expect(await refusalOf(late)).toMatchObject({
      code: 'stock_expired',
      fields: [{ field: 'stockKeyId', message: expect.stringContaining('LOT-1: 2027-01-09') }],
    });
    await expectNothingPosted();
    await dispense(take('10'), expiringOn(TODAY));
    expect(await onHandAtTheLine()).toEqual(['690']);
  });

  it('#1504 TC4 takes part of a drum, which still holds the rest', async () => {
    await trackByLot(items.binder.id, { inDrums: true });
    const drum = { code: 'DRUM-1', typeKey: 'type_drum' };
    const stockKeyId = await putDown(items.binder.id, wired.placeId, {
      value: '200',
      lot: { code: 'LOT-1' },
      handlingUnit: drum,
    });
    await releaseNewOrder(wired);
    const [line] = await asPlanner((tx) =>
      tx.select().from(productionOrderLine).orderBy(productionOrderLine.lineNumber),
    );
    await dispense({
      commandId: uuidv7(),
      businessDate: TODAY,
      orderLineId: line?.id,
      stockKeyId,
      quantity: kilograms('36.5'),
    });
    expect(await stockAt(wired.placeId)).toMatchObject([
      { stockKeyId, onHand: { value: '163.5' }, handlingUnit: { code: 'DRUM-1' } },
    ]);
  });

  it('#1504 TC5 refuses the person who accepted the limit in force, and nobody else', async () => {
    const { orderId, binderLine, take } = await orderAtTheLine();
    await asPlanner((tx) =>
      insertDeviation(tx, home(), { orderId, orderLineId: binderLine.id, limitValue: '650' }),
    );
    expect(await refusalOf(floor().dispense(planner(), take('10')))).toMatchObject({
      code: 'order_deviation_accepted_by_self',
      fields: [{ field: 'orderLineId' }],
    });
    await expectNothingPosted();
    const { data: dispensed } = await dispense(take('650'));
    expect(dispensed.dispensed).toEqual(kilograms('650'));
  });

  it('#1504 TC5 judges against the newest limit that was accepted', async () => {
    const { orderId, binderLine, take } = await orderAtTheLine();
    await asPlanner(async (tx) => {
      const orderLine = { orderId, orderLineId: binderLine.id };
      const newest = { deviationNumber: 2, limitValue: '610' };
      await insertDeviation(tx, home(), { ...orderLine, ...newest });
      await insertDeviation(tx, home(), { ...orderLine, limitValue: '690' });
    });
    expect(await refusalOf(dispense(take('611')))).toMatchObject({
      code: 'order_line_above_limit',
      fields: [{ message: expect.stringContaining('against 610 KGM') }],
    });
  });

  it('#1504 TC6 posts once when the same dispensing is sent again', async () => {
    const { take } = await orderAtTheLine();
    const body = take('36.5');
    const first = await dispense(body);
    expect(await dispense(body)).toEqual(first);
    expect(await storedDispensings()).toHaveLength(1);
    expect(await onHandAtTheLine()).toEqual(['663.5']);
  });

  it('#1504 TC6 keeps no dispensing when the posting fails, and no posting when the rest fails', async () => {
    const { take } = await orderAtTheLine();
    const failing: ProductionPorts = {
      ...wired.ports,
      reportProduction: async (call) => {
        await wired.ports.reportProduction(call);
        throw new Error('the connection was lost');
      },
    };
    await expect(dispense(take('10'), failing)).rejects.toThrow('the connection was lost');
    await expectNothingPosted();
  });

  it('#1504 TC7 needs the right to dispense and the right to post production', async () => {
    const { take } = await orderAtTheLine();
    for (const missing of OPERATOR_KEYS) {
      const granted = OPERATOR_KEYS.filter((key) => key !== missing);
      const attempt = floor().dispense(requestBy(colleague(), granted), take('10'));
      await expect(attempt).rejects.toThrow(missing);
    }
    await expectNothingPosted();
  });

  it.each(['completed', 'closed', 'cancelled'])(
    '#1504 TC7 refuses a dispensing for an order that is %s',
    async (status) => {
      const { take } = await orderAtTheLine();
      await asPlanner((tx) => tx.update(productionOrder).set({ status }));
      expect(await refusalOf(dispense(take('10')))).toMatchObject({
        code: 'order_step_not_allowed',
        fields: [{ message: expect.stringContaining(`dispensing on ${status}`) }],
      });
      expect(await onHandAtTheLine()).toEqual(['700']);
    },
  );

  it('#1504 refuses a line that is finished', async () => {
    const { binderLine, take } = await orderAtTheLine();
    const finish = { finishedAt: new Date(), finishedById: author().id, finishedByName: 'Someone' };
    await asPlanner((tx) =>
      tx.update(productionOrderLine).set(finish).where(eq(productionOrderLine.id, binderLine.id)),
    );
    expect(await refusalOf(dispense(take('10')))).toMatchObject({ code: 'order_line_finished' });
    await expectNothingPosted();
  });

  it('#1504 refuses stock of another item than the line', async () => {
    const { fillerLine, take } = await orderAtTheLine();
    const wrongLine = take('10', { orderLineId: fillerLine.id });
    expect(await refusalOf(dispense(wrongLine))).toMatchObject({
      code: 'order_line_stock_mismatch',
      fields: [{ message: expect.stringContaining('line 2') }],
    });
    await expectNothingPosted();
  });

  it('#1504 does not find a line of another branch', async () => {
    const { take } = await orderAtTheLine();
    const elsewhere = requestBy(author(), OPERATOR_KEYS, otherBranch());
    expect(await refusalOf(floor().dispense(elsewhere, take('10')))).toMatchObject({
      code: 'order_line_not_found',
    });
    await expectNothingPosted();
  });

  it('#1504 passes on the refusal of inventory when there is not enough', async () => {
    const { orderId, binderLine, take } = await orderAtTheLine();
    await asPlanner((tx) =>
      insertDeviation(tx, home(), { orderId, orderLineId: binderLine.id, limitValue: '800' }),
    );
    expect(await refusalOf(dispense(take('700.5')))).toMatchObject({
      fields: [{ field: 'consumed.0.quantity' }],
    });
    await expectNothingPosted();
  });

  it('#1504 refuses stock at another place', async () => {
    const { take } = await orderAtTheLine();
    const elsewhere: ProductionPorts = {
      ...wired.ports,
      lookupStock: async (tx, ids) => {
        const found = await wired.ports.lookupStock(tx, ids);
        return new Map([...found].map(([id, stock]) => [id, { ...stock, placeId: uuidv7() }]));
      },
    };
    expect(await refusalOf(dispense(take('10'), elsewhere))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'stockKeyId', message: expect.stringContaining('production place') }],
    });
    await expectNothingPosted();
  });

  it.each([
    ['that nobody knows', (stock: StockRecord) => ({ ...stock, id: uuidv7() })],
    ['of another branch', (stock: StockRecord) => ({ ...stock, branchId: otherBranch() })],
  ])('#1504 refuses stock %s', async (_case, change) => {
    const { take } = await orderAtTheLine();
    const changed: ProductionPorts = {
      ...wired.ports,
      lookupStock: async (tx, ids) => {
        const found = [...(await wired.ports.lookupStock(tx, ids)).values()].map(change);
        return new Map(found.map((stock) => [stock.id, stock]));
      },
    };
    expect(await refusalOf(dispense(take('10'), changed))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'stockKeyId' }],
    });
    await expectNothingPosted();
  });

  it('#1504 takes ids in capitals too', async () => {
    const { binderLine, stockKeyId, take } = await orderAtTheLine();
    const capitals = {
      orderLineId: binderLine.id.toUpperCase(),
      stockKeyId: stockKeyId.toUpperCase(),
    };
    const { data: dispensed } = await dispense(take('10', capitals));
    expect(dispensed.orderLineId).toBe(binderLine.id);
  });

  it('#1504 converts grams exactly, and refuses a weight that inventory would round', async () => {
    const { take } = await orderAtTheLine();
    const { data: weighed } = await dispense(
      take('1', { quantity: { value: '36500', unit: 'GRM' } }),
    );
    expect(weighed.dispensed).toEqual(kilograms('36.5'));
    expect(await onHandAtTheLine()).toEqual(['663.5']);
    const pounds = take('1', { quantity: { value: '1', unit: 'LBR' } });
    expect(await refusalOf(dispense(pounds))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'quantity', message: expect.stringContaining('KGM') }],
    });
    expect(await onHandAtTheLine()).toEqual(['663.5']);
  });

  it('#1504 audits the dispensing', async () => {
    const { take } = await orderAtTheLine();
    await dispense(take('36.5'));
    const [row] = await storedDispensings();
    const audits = await asPlanner((tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(eq(auditEntryProbe.entity, 'production_order_dispensing')),
    );
    expect(audits).toContainEqual(
      expect.objectContaining({
        entityId: row?.id,
        fieldName: 'quantity_value',
        afterValue: '36.5',
      }),
    );
  });
});
