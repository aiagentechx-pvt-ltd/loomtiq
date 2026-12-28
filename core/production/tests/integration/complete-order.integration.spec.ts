import { uuidv7 } from '@loomtiq/db';
import { deriveCommandId } from '@loomtiq/write';
import { finalFiguresSchema } from '../../domain/final-figures';
import type { ProductionPorts } from '../../index';
import {
  finishLines,
  floor,
  kilograms,
  operator,
  releaseWithFinishedLines,
  releaseWithStockAtTheLine,
  reportBody,
  storedLines,
} from './floor-command-fixture';
import { INVENTORY_KEYS, storedRequests, TODAY } from './inventory-fixture';
import { releaseHoldDuring } from './lock-fixture';
import {
  nextStep,
  planner,
  publish,
  releaseNewOrder,
  saveDraft,
  storedEvents,
  storedOrders,
} from './order-command-fixture';
import { pieces, releasePackedOrder } from './packed-order-fixture';
import { decide, REQUEST_KEY, wiredToQuality } from './quality-fixture';
import {
  ALL_KEYS,
  author,
  byPercentage,
  items,
  orders,
  refusalOf,
  requestBy,
} from './recipe-command-fixture';
import { database } from './recipe-fixture';
import {
  bring,
  closeRequest,
  putDown,
  releaseWithHeldStock,
  stockAt,
  trackByLot,
} from './stock-fixture';

let wired: Awaited<ReturnType<typeof wiredToQuality>>;

const complete = (body: object, ports: ProductionPorts = wired.ports) =>
  orders(ports).complete(planner(), body);

const close = (body: object, ports: ProductionPorts = wired.ports) =>
  orders(ports).close(planner(), body);

const reporter = () => requestBy(author(), [...ALL_KEYS, ...INVENTORY_KEYS, REQUEST_KEY]);

const reportLine = (orderId: string, line: object) =>
  floor(wired.ports).reportOutput(reporter(), reportBody(orderId, [line]));

/** Brings output into the store, or into quality when it says so. The first report starts the order, which is at version 3 then. */
const report = (orderId: string, change: object = {}) =>
  reportLine(orderId, {
    kind: 'made',
    itemId: items.made.id,
    quantity: kilograms('950'),
    toLocationId: wired.storeId,
    lotCode: 'LOT_A',
    ...change,
  });

/** A completed order, and the body that closes it. */
async function completeNewOrder() {
  const { body } = await releaseWithFinishedLines(wired);
  await report(body.orderId);
  await complete(nextStep(body.orderId, 3));
  return nextStep(body.orderId, 4);
}

const statusNow = async () => (await storedOrders()).map(({ status }) => status);

const figuresOf = async (toStatus: string) =>
  (await storedEvents()).find((event) => event.toStatus === toStatus)?.finalFigures;

/** The items in `toInspect` need an inspection. */
async function setUp(toInspect: readonly string[] = []) {
  wired = await wiredToQuality(toInspect);
  await trackByLot(items.made.id);
}

beforeEach(async () => {
  await database.reset();
});

describe('completing an order', () => {
  beforeEach(() => setUp());

  it('#1513 TC1 closes its request as done and frees the stock held for it', async () => {
    const { body } = await releaseWithHeldStock(wired);
    await finishLines(wired, body.orderId);
    await report(body.orderId);
    const step = nextStep(body.orderId, 3);
    const { data: completed } = await complete(step);
    expect(completed).toEqual({
      commandId: step.commandId,
      orderId: body.orderId,
      status: 'completed',
      version: 4,
    });
    expect(await storedRequests()).toMatchObject([
      { state: 'closed', lines: [{ allocated: { value: '0' } }, { allocated: { value: '0' } }] },
    ]);
  });

  it('#1513 TC1 stores no figures yet, because corrections and returns may follow', async () => {
    await completeNewOrder();
    expect((await storedEvents()).at(-1)).toMatchObject({
      fromStatus: 'in_progress',
      toStatus: 'completed',
      reason: 'completed',
      finalFigures: null,
      createdByName: author().email,
    });
  });

  it('#1513 completes an order whose request is closed already', async () => {
    const { body, request } = await releaseWithFinishedLines(wired);
    const { materialRequestId, version } = request;
    await report(body.orderId);
    await closeRequest({ materialRequestId, version });
    await complete(nextStep(body.orderId, 3));
    expect(await statusNow()).toEqual(['completed']);
  });

  it('#1513 TC2 refuses an order whose main output was never reported', async () => {
    const expected = { kind: 'share', percent: '0.5' };
    const { recipeVersionId } = await publish({
      outputs: [byPercentage.outputs[0], { role: 'co_product', itemId: items.binder.id, expected }],
    });
    const draft = await saveDraft(wired, { recipeVersionId });
    const { data: released } = await orders(wired.ports).release(planner(), draft);
    const { orderId } = released;
    await report(orderId, {
      itemId: items.binder.id,
      quantity: kilograms('5'),
      lotCode: null,
    });
    expect(await refusalOf(complete(nextStep(orderId, 3)))).toMatchObject({
      code: 'order_main_output_not_reported',
      fields: [{ field: 'orderId' }],
    });
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
  });

  it('#1513 TC3 changes nothing without the right to end the material request', async () => {
    const { body } = await releaseWithFinishedLines(wired);
    await report(body.orderId);
    const withoutInventory = requestBy(author(), ALL_KEYS);
    const attempt = orders(wired.ports).complete(withoutInventory, nextStep(body.orderId, 3));
    await expect(attempt).rejects.toThrow('inventory.material-request.cancel');
    expect(await statusNow()).toEqual(['in_progress']);
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
  });

  it('#1513 TC5 completes an order with a low yield', async () => {
    const { body } = await releaseWithFinishedLines(wired);
    await report(body.orderId, { quantity: kilograms('1') });
    await complete(nextStep(body.orderId, 3));
    expect(await statusNow()).toEqual(['completed']);
  });

  it('#1513 TC6 closes the request once when the completion is sent again', async () => {
    const { body } = await releaseWithFinishedLines(wired);
    await report(body.orderId);
    const step = nextStep(body.orderId, 3);
    const sent: string[] = [];
    const listening: ProductionPorts = {
      ...wired.ports,
      closeMaterialRequest: (call) => {
        sent.push(call.command.commandId);
        return wired.ports.closeMaterialRequest(call);
      },
    };
    const first = await complete(step, listening);
    expect(await complete(step, listening)).toEqual(first);
    expect(sent).toEqual([deriveCommandId(step.commandId, 'close_material_request')]);
  });

  it('#1513 asks to try again when a store lets a hold go at that moment', async () => {
    const { body, toIssue } = await releaseWithHeldStock(wired);
    await finishLines(wired, body.orderId);
    await report(body.orderId);
    const step = nextStep(body.orderId, 3);
    const attempt = releaseHoldDuring(toIssue.reservationId, () => refusalOf(complete(step)));
    expect(await attempt).toMatchObject({ code: 'write_conflict_retry' });
    expect(await statusNow()).toEqual(['in_progress']);
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
    await complete(step);
    expect(await storedRequests()).toMatchObject([{ state: 'closed' }]);
  });

  it('#1513 refuses an order that changed since the person read it', async () => {
    const { body } = await releaseWithFinishedLines(wired);
    await report(body.orderId);
    expect(await refusalOf(complete(nextStep(body.orderId, 2)))).toMatchObject({
      conflict: { version: 3 },
    });
  });
});

describe('completing an order with open lines', () => {
  beforeEach(() => setUp());

  const finish = (orderLineId: string | undefined) =>
    floor(wired.ports).finishLine(operator(), { commandId: uuidv7(), orderLineId });

  it('#2140 TC1 is refused while a line of the recipe is not finished, and names the line', async () => {
    const { body } = await releaseNewOrder(wired);
    await report(body.orderId);
    expect(await refusalOf(complete(nextStep(body.orderId, 3)))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'orderId', message: expect.stringContaining('not finished: 1, 2.') }],
    });
    expect(await statusNow()).toEqual(['in_progress']);
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
  });

  it('#2140 TC1 is refused while an extra line is not finished', async () => {
    const { body } = await releaseWithFinishedLines(wired);
    const { orderId } = body;
    const { data: added } = await floor(wired.ports).addExtraLine(operator(), {
      commandId: uuidv7(),
      orderId,
      itemId: items.liquid.id,
      quantity: { value: '1', unit: 'LTR' },
      reasonCode: 'reason_a',
    });
    await report(orderId);
    expect(await refusalOf(complete(nextStep(orderId, 3)))).toMatchObject({
      fields: [{ field: 'orderId', message: expect.stringContaining('not finished: 3.') }],
    });
    await finish(added.orderLineId);
    await complete(nextStep(orderId, 3));
    expect(await statusNow()).toEqual(['completed']);
  });

  it('#2140 TC2 completes once a line within its limits and one below them are finished', async () => {
    const { orderId, take, binderLine } = await releaseWithStockAtTheLine(wired);
    await floor(wired.ports).dispense(operator(), take('600'));
    await finish(binderLine.id);
    await finishLines(wired, orderId);
    await report(orderId);
    await complete(nextStep(orderId, 3));
    expect(await statusNow()).toEqual(['completed']);
  });

  it.each([
    [
      'linked to the density of its lot',
      {
        quantity: { value: '0.4', unit: 'LTR' },
        linkAttributeKey: 'density',
        linkRule: 'multiply',
      },
    ],
    ['with a fixed weight for each piece', {}],
  ])(
    '#2140 TC3 asks only that the line for the bulk of a packed item is finished, %s',
    async (_case, bulkLine) => {
      const orderId = await releasePackedOrder(wired, { bulkLine });
      const bulkLineId = (await storedLines()).find(({ itemId }) => itemId === items.made.id)?.id;
      await report(orderId);
      expect(await refusalOf(complete(nextStep(orderId, 3)))).toMatchObject({
        fields: [
          { field: 'orderId', message: expect.stringContaining('not finished: 1, 2, 3, 4.') },
        ],
      });
      // Nothing is dispensed against it, and nobody accepted that.
      await finish(bulkLineId);
      await finishLines(wired, orderId);
      await complete(nextStep(orderId, 3));
      expect(await statusNow()).toEqual(['completed']);
    },
  );
});

describe('completing an order whose output is inspected', () => {
  beforeEach(() => setUp([items.made.id]));

  /** Reports the main output on hold, and gives its inspection request. */
  async function reportHeld() {
    const { body } = await releaseWithFinishedLines(wired);
    const { data: reported } = await report(body.orderId, { toLocationId: wired.qualityId });
    const [requestId = ''] = reported.inspectionRequestIds;
    return { step: nextStep(body.orderId, 3), requestId };
  }

  it('#1513 TC2 waits for the inspection of its output', async () => {
    const { step, requestId } = await reportHeld();
    expect(await refusalOf(complete(step))).toMatchObject({
      code: 'order_output_not_settled',
      fields: [{ field: 'orderId', message: expect.stringContaining('lot LOT_A, 950 KGM') }],
    });
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
    await decide(requestId, 'release');
    await complete(step);
    expect(await statusNow()).toEqual(['completed']);
  });

  it('#1513 TC2 waits for a new report after quality asked to adjust the lot', async () => {
    const { step, requestId } = await reportHeld();
    await decide(requestId, 'adjust');
    expect(await refusalOf(complete(step))).toMatchObject({
      code: 'order_output_not_settled',
      fields: [{ field: 'orderId', message: expect.stringContaining('lot LOT_A, 950 KGM') }],
    });
  });
});

describe('closing an order', () => {
  beforeEach(() => setUp());

  it('#1513 TC1 stores the yield of each output, and never changes it', async () => {
    const step = await completeNewOrder();
    const { data: closed } = await close(step);
    expect(closed).toMatchObject({ status: 'closed', version: 5 });
    const figures = finalFiguresSchema.parse(await figuresOf('closed'));
    expect(figures).toEqual({
      outputs: [
        {
          outputNumber: 1,
          expected: kilograms('985'),
          reported: kilograms('950'),
          yield: { value: '96.446701', unit: 'P1' },
        },
      ],
      packingUse: [],
    });
    expect(await refusalOf(close(nextStep(step.orderId, 5)))).toMatchObject({
      code: 'order_step_not_allowed',
    });
    expect(await figuresOf('closed')).toEqual(figures);
  });

  it('#1513 TC1 stores the loss of each lot that was packed', async () => {
    await trackByLot(items.packed.id);
    const orderId = await releasePackedOrder(wired);
    await report(orderId, { quantity: kilograms('500') });
    const [bulk] = await stockAt(wired.storeId);
    await reportLine(orderId, {
      kind: 'packed',
      itemId: items.packed.id,
      bulk: { stockKeyId: bulk?.stockKeyId, quantity: kilograms('400.5') },
      materials: [],
      pieces: [{ toLocationId: wired.storeId, quantity: pieces('800') }],
    });
    await finishLines(wired, orderId);
    await complete(nextStep(orderId, 3));
    await close(nextStep(orderId, 4));
    expect(await figuresOf('closed')).toMatchObject({
      outputs: [
        { reported: kilograms('500'), yield: { value: '50.761421' } },
        { reported: pieces('800'), yield: { value: '100.000000' } },
      ],
      packingUse: [
        {
          kind: 'compared',
          bulkLot: { code: 'LOT_A' },
          expected: kilograms('400.000'),
          loss: kilograms('0.5'),
        },
      ],
    });
  });

  it('#2140 TC4 closes an order whose main output was all reversed, on a yield of zero', async () => {
    const { body } = await releaseWithFinishedLines(wired);
    const { orderId } = body;
    const { data: reported } = await report(orderId);
    await complete(nextStep(orderId, 3));
    await floor(wired.ports).reversePosting(reporter(), {
      commandId: uuidv7(),
      businessDate: TODAY,
      orderId,
      movementId: reported.movementIds[0],
      reasonCode: 'wrong_quantity',
    });
    const { data: closed } = await close(nextStep(orderId, 5));
    expect(closed).toMatchObject({ status: 'closed', version: 6 });
    expect(await figuresOf('closed')).toMatchObject({
      outputs: [
        { outputNumber: 1, reported: kilograms('0'), yield: { value: '0.000000', unit: 'P1' } },
      ],
      packingUse: [],
    });
  });

  it('#1513 closes only an order that is completed', async () => {
    const { body } = await releaseWithFinishedLines(wired);
    await report(body.orderId);
    expect(await refusalOf(close(nextStep(body.orderId, 3)))).toMatchObject({
      code: 'order_step_not_allowed',
      fields: [{ message: expect.stringContaining('in_progress to closed') }],
    });
  });

  it.each(['completed', 'closed'])(
    '#1513 TC4 takes no dispensing, output or extra line on a %s order',
    async (status) => {
      const step = await completeNewOrder();
      if (status === 'closed') {
        await close(step);
      }
      const { orderId } = step;
      const [line] = await storedLines();
      const dispensing = {
        commandId: uuidv7(),
        businessDate: TODAY,
        orderLineId: line?.id,
        stockKeyId: uuidv7(),
        quantity: kilograms('1'),
      };
      const extraLine = {
        commandId: uuidv7(),
        orderId,
        itemId: items.binder.id,
        quantity: kilograms('1'),
        reasonCode: 'reason_a',
      };
      const refused = { code: 'order_step_not_allowed' };
      const onFloor = floor(wired.ports);
      expect(await refusalOf(onFloor.dispense(reporter(), dispensing))).toMatchObject(refused);
      expect(await refusalOf(onFloor.addExtraLine(reporter(), extraLine))).toMatchObject(refused);
      expect(await refusalOf(report(orderId))).toMatchObject(refused);
    },
  );

  it('#1513 TC4 takes leftovers back while completed, and nothing once closed', async () => {
    const inStore = await putDown(items.binder.id, wired.storeId, { value: '10' });
    const { body: released } = await releaseWithFinishedLines(wired);
    const { orderId } = released;
    await report(orderId);
    const [order] = await storedOrders();
    await bring(order ?? null, { stockKeyId: inStore, value: '10' }, wired.placeId);
    await complete(nextStep(orderId, 3));
    const [line] = await storedLines();
    const [leftover] = await stockAt(wired.placeId);
    const giveBack = () =>
      floor(wired.ports).returnLeftover(reporter(), {
        commandId: uuidv7(),
        businessDate: TODAY,
        orderId,
        orderLineId: line?.id,
        from: { kind: 'stock', stockKeyId: leftover?.stockKeyId },
        quantity: kilograms('4'),
        toLocationId: wired.storeId,
      });
    expect((await giveBack()).data).toMatchObject({ status: 'completed' });
    await close(nextStep(orderId, 4));
    expect(await refusalOf(giveBack())).toMatchObject({ code: 'order_step_not_allowed' });
  });

  it.each([
    ['production.order.edit', 'complete', 3],
    ['production.order.approve', 'close', 4],
  ] as const)('#1513 TC3 needs %s to %s an order', async (key, step, version) => {
    const { body } = await releaseWithFinishedLines(wired);
    await report(body.orderId);
    if (step === 'close') {
      await complete(nextStep(body.orderId, 3));
    }
    const others = [...ALL_KEYS, ...INVENTORY_KEYS].filter((granted) => granted !== key);
    const attempt = orders(wired.ports)[step](
      requestBy(author(), others),
      nextStep(body.orderId, version),
    );
    await expect(attempt).rejects.toThrow(key);
  });
});
