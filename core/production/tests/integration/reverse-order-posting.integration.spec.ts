import { eq } from 'drizzle-orm';
import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { readMovement, transferCommand } from '@loomtiq/inventory';
import { auditEntryProbe } from '@loomtiq/testing';
import { deriveCommandId } from '@loomtiq/write';
import type { ProductionPorts } from '../../index';
import {
  finishLines,
  floor,
  kilograms,
  operator,
  releaseWithStockAtTheLine,
  reportBody,
  storedDispensings,
  storedLines,
} from './floor-command-fixture';
import {
  createPlace,
  INVENTORY_KEYS,
  inventoryPorts,
  inventoryReader,
  readPorts,
  runInInventory,
  TODAY,
} from './inventory-fixture';
import {
  nextStep,
  planner,
  releaseNewOrder,
  saveDraft,
  storedEvents,
  storedOrders,
} from './order-command-fixture';
import { asPlanner, branchOf } from './order-fixture';
import { pieces, releasePackedOrder } from './packed-order-fixture';
import { decide, inspectionRequests, REQUEST_KEY, wiredToQuality } from './quality-fixture';
import {
  ALL_KEYS,
  author,
  colleague,
  items,
  orders,
  refusalOf,
  requestBy,
} from './recipe-command-fixture';
import { database, home } from './recipe-fixture';
import { bring, issue, putDown, releaseWithHeldStock, stockAt, trackByLot } from './stock-fixture';

const NOT_REVERSIBLE = inventoryCommandErrors.reversalNotAllowed.message;
const NOT_ENOUGH = inventoryCommandErrors.insufficientStock.message;

let wired: Awaited<ReturnType<typeof wiredToQuality>>;

const supervisor = () => requestBy(author(), [...ALL_KEYS, ...INVENTORY_KEYS, REQUEST_KEY]);

const reversalOf = (orderId: string, movementId: string | undefined, change: object = {}) => ({
  commandId: uuidv7(),
  businessDate: TODAY,
  orderId,
  movementId,
  reasonCode: 'wrong_quantity',
  ...change,
});

const reverse = (body: object, ports: ProductionPorts = wired.ports) =>
  floor(ports).reversePosting(supervisor(), body);

/** Dispenses and gives the movements that it posted. */
async function dispense(body: object): Promise<string[]> {
  const { data: dispensed } = await floor(wired.ports).dispense(supervisor(), body);
  return dispensed.movementIds;
}

/** Reports lines of output and gives the movements that it posted. */
async function report(orderId: string, ...lines: readonly object[]): Promise<string[]> {
  const body = reportBody(orderId, lines);
  const { data: reported } = await floor(wired.ports).reportOutput(supervisor(), body);
  return reported.movementIds;
}

const made = (change: object = {}) => ({
  kind: 'made',
  itemId: items.made.id,
  quantity: kilograms('500'),
  toLocationId: wired.storeId,
  lotCode: 'LOT_A',
  ...change,
});

const onHandAt = async (placeId: string) =>
  (await stockAt(placeId)).map(({ item, onHand }) => `${item.code} ${onHand.value}`).sort();

/** The items in `toInspect` need an inspection. */
async function setUp(toInspect: readonly string[] = []) {
  wired = await wiredToQuality(toInspect);
  await trackByLot(items.made.id);
}

/** An order in progress with 36.5 kg dispensed out of 700 at its place. */
async function orderWithDispensing() {
  const order = await releaseWithStockAtTheLine(wired);
  const [movementId = ''] = await dispense(order.take('36.5'));
  return { ...order, movementId };
}

beforeEach(async () => {
  await database.reset();
});

describe('reversing a dispensing', () => {
  beforeEach(() => setUp());

  it('#1514 TC1 writes a reversal row linked to it and leaves the first row as it was', async () => {
    const { orderId, movementId } = await orderWithDispensing();
    const [before] = await storedDispensings();
    const sent = reversalOf(orderId, movementId);
    const { data: reversed } = await reverse(sent);
    const [reversalId] = reversed.movementIds;
    expect(reversed).toEqual({
      commandId: sent.commandId,
      orderId,
      status: 'in_progress',
      movementIds: [expect.any(String)],
    });
    const { orderLineId, stockKeyId, lotId, quantityValue, quantityUnit } = before ?? {};
    expect(await storedDispensings()).toEqual([
      before,
      expect.objectContaining({
        ...{ orderId, orderLineId, stockKeyId, lotId, quantityValue, quantityUnit },
        reversesId: before?.id,
        movementId: reversalId,
        createdByName: author().email,
      }),
    ]);
    expect(await onHandAt(wired.placeId)).toEqual(['BINDER 700']);
  });

  it('#1989 TC6 keeps the lot of the dispensing on its reversal', async () => {
    const { orderId, movementId } = await orderWithDispensing();
    const [stock] = await stockAt(wired.placeId);
    await reverse(reversalOf(orderId, movementId));
    const lotIds = (await storedDispensings()).map(({ lotId }) => lotId);
    expect(stock?.lot?.code).toBe('LOT-1');
    expect(lotIds).toEqual([stock?.lot?.id, stock?.lot?.id]);
  });

  it('#1514 TC1 takes it off the total of the line', async () => {
    const { orderId, movementId, take } = await orderWithDispensing();
    await reverse(reversalOf(orderId, movementId));
    const { data: dispensed } = await floor(wired.ports).dispense(supervisor(), take('30'));
    expect(dispensed.dispensed).toEqual(kilograms('30'));
  });

  it('#1514 TC3 refuses a reversal without a reason from the list', async () => {
    const { orderId, movementId } = await orderWithDispensing();
    for (const reasonCode of [undefined, 'because']) {
      const body = reversalOf(orderId, movementId, { reasonCode });
      expect(await refusalOf(reverse(body))).toMatchObject({ fields: [{ field: 'reasonCode' }] });
    }
    expect(await storedDispensings()).toHaveLength(1);
  });

  it('#1514 TC3 stores the reason and the note, with an event and an audit of the order', async () => {
    const { orderId, movementId } = await orderWithDispensing();
    const change = { reasonCode: 'entered_twice', note: 'Weighed once.' };
    const { data: reversed } = await reverse(reversalOf(orderId, movementId, change));
    const reversalId = reversed.movementIds[0] ?? '';
    expect((await storedEvents()).at(-1)).toMatchObject({
      fromStatus: 'in_progress',
      toStatus: 'in_progress',
      reason: 'posting_reversed',
      reasonCode: 'entered_twice',
      movementId,
    });
    expect(
      await readMovement(inventoryReader(), readPorts, { movementId: reversalId, query: {} }),
    ).toMatchObject({
      reversalOf: movementId,
      reasonCode: 'entered_twice',
      note: 'Weighed once.',
    });
    const audits = await asPlanner((tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entityId, orderId)),
    );
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fieldName: 'reversed_movement_id', afterValue: movementId }),
        expect.objectContaining({ fieldName: 'reversal_movement_id', afterValue: reversalId }),
        expect.objectContaining({ fieldName: 'reversal_reason', afterValue: 'entered_twice' }),
      ]),
    );
  });

  it.each([
    ['production.order.edit', [...INVENTORY_KEYS, 'production.dispensing.save']],
    ['inventory.reversal.save', ['production.order.edit']],
  ])('#1514 TC5 refuses a caller without %s', async (missing, keys) => {
    const { orderId, movementId } = await orderWithDispensing();
    const attempt = floor(wired.ports).reversePosting(
      requestBy(colleague(), keys),
      reversalOf(orderId, movementId),
    );
    await expect(attempt).rejects.toThrow(`Missing permission ${missing}.`);
    expect(await storedDispensings()).toHaveLength(1);
  });

  it('#1514 TC6 refuses a movement that was reversed already, and a reversal', async () => {
    const { orderId, movementId } = await orderWithDispensing();
    const { data: reversed } = await reverse(reversalOf(orderId, movementId));
    for (const again of [movementId, reversed.movementIds[0]]) {
      expect(await refusalOf(reverse(reversalOf(orderId, again)))).toMatchObject({
        fields: [{ field: 'movementId', message: expect.stringContaining(NOT_REVERSIBLE) }],
      });
    }
    expect(await storedDispensings()).toHaveLength(2);
  });

  it('#1514 TC8 posts once when the request is sent again', async () => {
    const { orderId, movementId } = await orderWithDispensing();
    const body = reversalOf(orderId, movementId);
    const sent: string[] = [];
    const listening: ProductionPorts = {
      ...wired.ports,
      reverseDocumentMovement: (call) => {
        sent.push(call.command.commandId);
        return wired.ports.reverseDocumentMovement(call);
      },
    };
    const { data: first } = await reverse(body, listening);
    const { data: again } = await reverse(body, listening);
    expect(again).toEqual(first);
    expect(sent).toEqual([deriveCommandId(body.commandId, 'reverse_document_movement')]);
    expect(await storedDispensings()).toHaveLength(2);
    expect(await onHandAt(wired.placeId)).toEqual(['BINDER 700']);
  });

  it('#1514 takes ids in capitals too', async () => {
    const { orderId, movementId } = await orderWithDispensing();
    await reverse(reversalOf(orderId.toUpperCase(), movementId.toUpperCase()));
    expect(await storedDispensings()).toHaveLength(2);
  });
});

/** Which lines of the order are finished, by their numbers. */
const finishedLineNumbers = async (orderId: string) =>
  (await storedLines())
    .filter((line) => line.orderId === orderId && line.finishedAt !== null)
    .map(({ lineNumber }) => lineNumber);

const finish = (orderLineId: string) =>
  floor(wired.ports).finishLine(operator(), { commandId: uuidv7(), orderLineId });

/** Completes the order at the version it has now. */
async function complete(orderId: string) {
  const order = (await storedOrders()).find(({ id }) => id === orderId);
  return orders(wired.ports).complete(planner(), nextStep(orderId, order?.version ?? 0));
}

describe('reversing a dispensing of a finished line', () => {
  beforeEach(() => setUp());

  it('#2287 TC1 opens the line, and the audit keeps who had finished it', async () => {
    const { orderId, take, binderLine } = await releaseWithStockAtTheLine(wired);
    const [movementId] = await dispense(take('600'));
    await finishLines(wired, orderId);
    await reverse(reversalOf(orderId, movementId));
    const [binder, filler] = await storedLines();
    expect(binder).toMatchObject({ finishedAt: null, finishedById: null, finishedByName: null });
    expect(filler?.finishedAt).not.toBeNull();
    const audits = await asPlanner((tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entityId, binderLine.id)),
    );
    const finishedByAudits = audits.filter(({ fieldName }) => fieldName === 'finished_by_name');
    const finishedBy = colleague().email;
    expect(finishedByAudits).toHaveLength(2);
    expect(finishedByAudits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ beforeValue: null, afterValue: finishedBy }),
        expect.objectContaining({ beforeValue: finishedBy, afterValue: null }),
      ]),
    );
  });

  it('#2287 TC2 lets the order complete only once the line is finished again', async () => {
    const { orderId, take, binderLine } = await releaseWithStockAtTheLine(wired);
    const [movementId] = await dispense(take('600'));
    // Alone, because finishLines accepts a limit, and who accepted one cannot dispense afterwards.
    await finish(binderLine.id);
    await finishLines(wired, orderId);
    await report(orderId, made());
    await reverse(reversalOf(orderId, movementId));
    expect(await refusalOf(complete(orderId))).toMatchObject({
      fields: [{ field: 'orderId', message: expect.stringContaining('not finished: 1.') }],
    });
    await dispense(take('598'));
    await finish(binderLine.id);
    await complete(orderId);
    expect((await storedOrders()).map(({ status }) => status)).toEqual(['completed']);
  });

  it('#2287 TC3 judges the opened line against its limits, also those accepted before', async () => {
    const { orderId, take, binderLine } = await releaseWithStockAtTheLine(wired);
    const [movementId] = await dispense(take('500'));
    await floor(wired.ports).acceptDeviation(planner(), {
      commandId: uuidv7(),
      orderLineId: binderLine.id,
      limit: { side: 'lower', quantity: kilograms('500') },
      reason: 'The rest of the lot is damp',
    });
    await finish(binderLine.id);
    await reverse(reversalOf(orderId, movementId));
    expect(await refusalOf(finish(binderLine.id))).toMatchObject({
      code: 'order_line_below_limit',
    });
    await floor(wired.ports).dispense(operator(), take('500'));
    await finish(binderLine.id);
    expect(await finishedLineNumbers(orderId)).toEqual([1]);
  });

  it('#2287 TC4 opens the line also when the rest is within its limits', async () => {
    const { orderId, take, binderLine } = await releaseWithStockAtTheLine(wired);
    await dispense(take('600'));
    const [movementId] = await dispense(take('1'));
    await finish(binderLine.id);
    await reverse(reversalOf(orderId, movementId));
    expect(await finishedLineNumbers(orderId)).toEqual([]);
  });

  it('#2287 TC5 opens nothing when output is reversed', async () => {
    const { orderId, take } = await releaseWithStockAtTheLine(wired);
    await dispense(take('600'));
    const [movementId] = await report(orderId, made());
    await finishLines(wired, orderId);
    await reverse(reversalOf(orderId, movementId));
    expect(await finishedLineNumbers(orderId)).toEqual([1, 2]);
  });

  it('#2287 TC6 leaves the line finished on a completed order', async () => {
    const { orderId, take } = await releaseWithStockAtTheLine(wired);
    const [movementId] = await dispense(take('600'));
    await report(orderId, made());
    await finishLines(wired, orderId);
    await complete(orderId);
    expect((await reverse(reversalOf(orderId, movementId))).data.status).toBe('completed');
    expect(await finishedLineNumbers(orderId)).toEqual([1, 2]);
  });
});

describe('which postings an order may reverse', () => {
  beforeEach(() => setUp());

  it('#1514 TC2 refuses a movement of another order', async () => {
    const { movementId } = await orderWithDispensing();
    const [first] = await storedOrders();
    const draft = await saveDraft(wired, { recipeVersionId: first?.recipeVersionId ?? '' });
    const { data: other } = await orders(wired.ports).release(planner(), draft);
    await report(other.orderId, made());
    expect(await refusalOf(reverse(reversalOf(other.orderId, movementId)))).toMatchObject({
      code: 'order_posting_mismatch',
      fields: [{ field: 'movementId' }],
    });
  });

  it('#1514 TC2 refuses an issue against the material request of the order', async () => {
    const { body, toIssue } = await releaseWithHeldStock(wired);
    await report(body.orderId, made());
    const { movementId } = await issue(toIssue);
    expect(await refusalOf(reverse(reversalOf(body.orderId, movementId)))).toMatchObject({
      code: 'order_posting_mismatch',
      fields: [{ field: 'movementId' }],
    });
  });

  it('#1514 refuses to undo an issue whose stock was used, though other stock of the lot lies there', async () => {
    await trackByLot(items.binder.id);
    const lot = { code: 'LOT-1' };
    const stockKeyId = await putDown(items.binder.id, wired.storeId, { value: '100', lot });
    const { body } = await releaseNewOrder(wired);
    const [binderLine] = await storedLines();
    const [issued, consumed] = await dispense({
      commandId: uuidv7(),
      businessDate: TODAY,
      orderLineId: binderLine?.id,
      stockKeyId,
      quantity: kilograms('36.5'),
    });
    await bring(null, { stockKeyId, value: '50' }, wired.placeId);
    expect(await refusalOf(reverse(reversalOf(body.orderId, issued)))).toMatchObject({
      code: 'order_leftover_too_much',
      fields: [{ field: 'movementId' }],
    });
    await reverse(reversalOf(body.orderId, consumed));
    await reverse(reversalOf(body.orderId, issued));
    expect(await onHandAt(wired.placeId)).toEqual(['BINDER 50']);
    expect(await onHandAt(wired.storeId)).toEqual(['BINDER 50']);
    expect(await refusalOf(reverse(reversalOf(body.orderId, issued)))).toMatchObject({
      fields: [{ field: 'movementId', message: expect.stringContaining(NOT_REVERSIBLE) }],
    });
  });

  it('#1514 #2287 TC5 undoes a return of leftovers and opens no line', async () => {
    const { orderId, binderLine, take } = await releaseWithStockAtTheLine(wired);
    await dispense(take('1'));
    const farStoreId = await createPlace('storage', 'STORE-9');
    const [order] = await storedOrders();
    const [stock] = await stockAt(wired.placeId);
    const stockKeyId = stock?.stockKeyId ?? '';
    const farStockKeyId = await putDown(items.binder.id, farStoreId, {
      value: '100',
      lot: { code: 'LOT-1' },
    });
    await bring(order ?? null, { stockKeyId: farStockKeyId, value: '20' }, wired.placeId);
    const { data: returned } = await floor(wired.ports).returnLeftover(supervisor(), {
      commandId: uuidv7(),
      businessDate: TODAY,
      orderId,
      orderLineId: binderLine.id,
      from: { kind: 'stock', stockKeyId },
      quantity: kilograms('5'),
      toLocationId: farStoreId,
    });
    await finishLines(wired, orderId);
    await reverse(reversalOf(orderId, returned.movementIds[0]));
    expect(await finishedLineNumbers(orderId)).toEqual([1, 2]);
    // 100 less the 20 brought to the line. The 5 returned are taken out again.
    expect(await onHandAt(farStoreId)).toEqual(['BINDER 80']);
  });

  it('#1514 TC4 is allowed while the order is completed and refused once it is closed', async () => {
    const { orderId, take } = await releaseWithStockAtTheLine(wired);
    const [first] = await dispense(take('10'));
    const [second] = await dispense(take('20'));
    await report(orderId, made());
    await finishLines(wired, orderId);
    await orders(wired.ports).complete(planner(), nextStep(orderId, 3));
    expect((await reverse(reversalOf(orderId, first))).data.status).toBe('completed');
    await orders(wired.ports).close(planner(), nextStep(orderId, 5));
    expect(await refusalOf(reverse(reversalOf(orderId, second)))).toMatchObject({
      code: 'order_step_not_allowed',
      fields: [{ field: 'orderId' }],
    });
  });

  it('#1514 stops a close that was prepared before the reversal', async () => {
    const { orderId, take } = await releaseWithStockAtTheLine(wired);
    const [movementId] = await dispense(take('10'));
    await report(orderId, made());
    await finishLines(wired, orderId);
    await orders(wired.ports).complete(planner(), nextStep(orderId, 3));
    await reverse(reversalOf(orderId, movementId));
    expect(
      await refusalOf(orders(wired.ports).close(planner(), nextStep(orderId, 4))),
    ).toMatchObject({ code: 'WRITE-003' });
  });

  it('#1514 refuses an order that nothing was posted against', async () => {
    const { body } = await releaseNewOrder(wired);
    expect(await refusalOf(reverse(reversalOf(body.orderId, uuidv7())))).toMatchObject({
      code: 'order_step_not_allowed',
    });
  });
});

describe('reversing output', () => {
  it('#1514 takes the output out of stock and out of what was reported', async () => {
    await setUp();
    const { body } = await releaseNewOrder(wired);
    const [movementId] = await report(body.orderId, made());
    await reverse(reversalOf(body.orderId, movementId));
    expect(await onHandAt(wired.storeId)).toEqual([]);
    const completing = orders(wired.ports).complete(planner(), nextStep(body.orderId, 4));
    expect(await refusalOf(completing)).toMatchObject({ code: 'order_main_output_not_reported' });
  });

  it('#1514 refuses output that is no longer where it was put down', async () => {
    await setUp();
    const { body } = await releaseNewOrder(wired);
    const [movementId] = await report(body.orderId, made());
    const [stock] = await stockAt(wired.storeId);
    await runInInventory(transferCommand({ branchId: branchOf(home()), ports: inventoryPorts }), {
      businessDate: TODAY,
      lines: [
        {
          stockKeyId: stock?.stockKeyId,
          quantity: kilograms('1'),
          toLocationId: wired.otherQualityId,
        },
      ],
    });
    expect(await refusalOf(reverse(reversalOf(body.orderId, movementId)))).toMatchObject({
      fields: [{ field: 'movementId', message: expect.stringContaining(NOT_ENOUGH) }],
    });
  });

  it('#1514 TC7 refuses output with an open inspection', async () => {
    await setUp([items.made.id]);
    const { body } = await releaseNewOrder(wired);
    const [movementId] = await report(body.orderId, made({ toLocationId: wired.qualityId }));
    expect(await refusalOf(reverse(reversalOf(body.orderId, movementId)))).toMatchObject({
      code: 'order_output_under_inspection',
      fields: [{ field: 'movementId' }],
    });
    expect(await onHandAt(wired.qualityId)).toEqual(['MADE 500']);
  });

  it('#1514 TC7 allows it once quality asked to adjust the lot', async () => {
    await setUp([items.made.id]);
    const { body } = await releaseNewOrder(wired);
    const [movementId] = await report(body.orderId, made({ toLocationId: wired.qualityId }));
    const [request] = await inspectionRequests();
    await decide(request?.id ?? '', 'adjust');
    await reverse(reversalOf(body.orderId, movementId));
    expect(await onHandAt(wired.qualityId)).toEqual([]);
  });

  /** Quality decides about the request that was opened last. */
  const decideLatest = async (action: 'adjust' | 'reject' | 'release') =>
    decide((await inspectionRequests()).at(-1)?.id ?? '', action);

  /** Reports 100 kg into the quality place, and quality decides about it. Gives the movement. */
  async function reportAndDecide(orderId: string, action: 'adjust' | 'release'): Promise<string> {
    const held = made({ toLocationId: wired.qualityId, quantity: kilograms('100') });
    const [movementId = ''] = await report(orderId, held);
    await decideLatest(action);
    return movementId;
  }

  it('#1514 never takes held output for a report that quality released', async () => {
    await setUp([items.made.id]);
    const { body } = await releaseNewOrder(wired);
    const released = await reportAndDecide(body.orderId, 'release');
    const adjusted = await reportAndDecide(body.orderId, 'adjust');
    for (const movementId of [released, adjusted]) {
      expect(await refusalOf(reverse(reversalOf(body.orderId, movementId)))).toMatchObject({
        fields: [{ field: 'movementId', message: expect.stringContaining('Quality has decided') }],
      });
    }
    expect(await onHandAt(wired.qualityId)).toEqual(['MADE 100', 'MADE 100']);
  });

  it('#1514 undoes one of two held reports of a lot, while both are still held', async () => {
    await setUp([items.made.id]);
    const { body } = await releaseNewOrder(wired);
    const first = await reportAndDecide(body.orderId, 'adjust');
    await reportAndDecide(body.orderId, 'adjust');
    await reverse(reversalOf(body.orderId, first));
    expect(await onHandAt(wired.qualityId)).toEqual(['MADE 100']);
  });

  /** An order that made 500 kg and packed 400 of it: one movement for the bulk, then the packing. */
  async function orderWithPacking() {
    await setUp();
    await trackByLot(items.packed.id);
    const orderId = await releasePackedOrder(wired);
    await report(orderId, made());
    const [bulk] = await stockAt(wired.storeId);
    const labels = await putDown(items.label.id, wired.placeId, { value: '900', unit: 'H87' });
    const labelLine = (await storedLines()).find(({ itemId }) => itemId === items.label.id);
    const packed = {
      kind: 'packed',
      itemId: items.packed.id,
      bulk: { stockKeyId: bulk?.stockKeyId, quantity: kilograms('400') },
      materials: [{ orderLineId: labelLine?.id, stockKeyId: labels, quantity: pieces('800') }],
      pieces: [{ toLocationId: wired.storeId, quantity: pieces('800') }],
    };
    const movementIds = await report(orderId, packed);
    return { orderId, labelLine, movementIds };
  }

  it('#1514 undoes a packing with its materials, and only then the move of its bulk', async () => {
    const { orderId, labelLine, movementIds } = await orderWithPacking();
    await report(orderId, made({ quantity: kilograms('600'), toLocationId: wired.placeId }));
    // The bulk of the later report would go back in its place.
    expect(await refusalOf(reverse(reversalOf(orderId, movementIds[0])))).toMatchObject({
      code: 'order_leftover_too_much',
      fields: [{ field: 'movementId' }],
    });
    await reverse(reversalOf(orderId, movementIds.at(-1)));
    expect(await onHandAt(wired.placeId)).toEqual(['LABEL 900', 'MADE 1000']);
    const [dispensing, reversal] = await storedDispensings();
    expect(reversal).toMatchObject({ reversesId: dispensing?.id, orderLineId: labelLine?.id });
    await reverse(reversalOf(orderId, movementIds[0]));
    expect(await onHandAt(wired.storeId)).toEqual(['MADE 500']);
  });

  it('#2287 TC7 opens the finished line of a material when its packing is reversed', async () => {
    const { orderId, labelLine, movementIds } = await orderWithPacking();
    await finishLines(wired, orderId);
    const finishedBefore = await finishedLineNumbers(orderId);
    await reverse(reversalOf(orderId, movementIds.at(-1)));
    expect(finishedBefore).toContain(labelLine?.lineNumber);
    expect(await finishedLineNumbers(orderId)).toEqual(
      finishedBefore.filter((lineNumber) => lineNumber !== labelLine?.lineNumber),
    );
  });

  /** Two orders that pack one item from one lot of bulk. */
  async function ordersOnOneLot() {
    await setUp([items.packed.id]);
    await trackByLot(items.packed.id);
    const first = await releasePackedOrder(wired);
    await report(first, made());
    const [order] = await storedOrders();
    const draft = await saveDraft(wired, {
      recipeVersionId: order?.recipeVersionId,
      packedOutputs: [{ itemId: items.packed.id, quantity: pieces('800') }],
    });
    const { data: second } = await orders(wired.ports).release(planner(), draft);
    const [bulk] = await stockAt(wired.storeId);
    const labels = await putDown(items.label.id, wired.placeId, { value: '900', unit: 'H87' });

    /** Packs 100 pieces into the quality place, and gives the movement of the packing. */
    const pack = async (orderId: string) => {
      const labelLine = (await storedLines()).find(
        (line) => line.orderId === orderId && line.itemId === items.label.id,
      );
      const movementIds = await report(orderId, {
        kind: 'packed',
        itemId: items.packed.id,
        bulk: { stockKeyId: bulk?.stockKeyId, quantity: kilograms('50') },
        materials: [{ orderLineId: labelLine?.id, stockKeyId: labels, quantity: pieces('100') }],
        pieces: [{ toLocationId: wired.qualityId, quantity: pieces('100') }],
      });
      return movementIds.at(-1);
    };
    return { first, second: second.orderId, pack };
  }

  it.each(['release', 'reject'] as const)(
    '#1945 TC1 #1945 TC2 never takes the held pieces of another order after a %s of its own',
    async (action) => {
      const { first, second, pack } = await ordersOnOneLot();
      const packingId = await pack(first);
      await decideLatest(action);
      await pack(second);
      await decideLatest('adjust');
      const before = await onHandAt(wired.qualityId);

      expect(await refusalOf(reverse(reversalOf(first, packingId)))).toMatchObject({
        fields: [{ field: 'movementId', message: expect.stringContaining('Quality has decided') }],
      });
      expect(await onHandAt(wired.qualityId)).toEqual(before);
    },
  );

  it('#1945 TC4 never takes the held pieces of another order after the pieces of the first were moved', async () => {
    const { first, second, pack } = await ordersOnOneLot();
    const packingId = await pack(first);
    await decideLatest('adjust');
    const [held] = await stockAt(wired.qualityId);
    await runInInventory(transferCommand({ branchId: branchOf(home()), ports: inventoryPorts }), {
      businessDate: TODAY,
      lines: [
        {
          stockKeyId: held?.stockKeyId,
          quantity: pieces('100'),
          toLocationId: wired.otherQualityId,
        },
      ],
    });
    await pack(second);
    // What was moved is inspected again, beside the pieces of the second order.
    for (const { id, state } of await inspectionRequests()) {
      if (state !== 'decided') {
        await decide(id, 'adjust');
      }
    }

    expect(await refusalOf(reverse(reversalOf(first, packingId)))).toMatchObject({
      fields: [{ field: 'movementId', message: expect.stringContaining('taken away') }],
    });
    expect(await onHandAt(wired.qualityId)).toEqual(['PACKED 100']);
  });

  it('#1945 never takes the pieces that another order packs while the reversal is under way', async () => {
    const { first, second, pack } = await ordersOnOneLot();
    const packingId = await pack(first);
    await decideLatest('release');
    const meeting: ProductionPorts = {
      ...wired.ports,
      reverseDocumentMovement: async (call) => {
        await pack(second);
        await decideLatest('adjust');
        return wired.ports.reverseDocumentMovement(call);
      },
    };

    expect(await refusalOf(reverse(reversalOf(first, packingId), meeting))).toMatchObject({
      fields: [{ field: 'movementId', message: expect.stringContaining('taken away') }],
    });
    expect(await onHandAt(wired.qualityId)).toEqual(['PACKED 100', 'PACKED 100']);
  });

  it('#1945 TC3 undoes the packing of one order while the pieces of both are held', async () => {
    const { first, second, pack } = await ordersOnOneLot();
    const packingId = await pack(first);
    await decideLatest('adjust');
    await pack(second);
    await decideLatest('adjust');

    await reverse(reversalOf(first, packingId));
    expect(await onHandAt(wired.qualityId)).toEqual(['PACKED 100']);
  });
});
