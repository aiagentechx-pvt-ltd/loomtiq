import 'reflect-metadata';
import {
  goodsReceiptDetailSchema,
  ledgerPageSchema,
  stockPageSchema,
  trackingErrors,
  worklistPageSchema,
  type StockLine,
  type WorklistRow,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  THREAD_CODE,
  draftMarkedCartons,
  receiveMarkedCartons,
} from './carton-announcement-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';
import { confirmedOrder, firstSeededOrder } from './purchase-order-steps';

const database = useTestDatabase();
const LOT_CODE = 'LOT-A';
const PIECES = { value: '10', unit: 'H87' };
const RECEIPTS_PATH = '/v1/purchasing/goods-receipts';
/** Received without inspection, and never tracked by lot here. */
const BUTTON_CODE = 'BTN-SHELL-01';

/** The demo inspects its thread, so every receipt of it lands on hold with an inspection request. */
describe('#1407 a goods receipt of an item tracked by lot through the host', () => {
  const host = useInspectionHost(database);
  const { attempt, step, startShift, saveDraftReceipt, confirmReceipt } = host;

  function itemIdOf(shift: InspectionShift, itemCode: string): string {
    const itemId = shift.seeded.itemIds[itemCode];
    if (!itemId) {
      throw new Error(`The demo seeded no item ${itemCode}.`);
    }
    return itemId;
  }

  async function trackThreadByLot(shift: InspectionShift): Promise<void> {
    await step(shift, {
      method: 'POST',
      path: '/v1/inventory/tracking-policy/dimensions',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        itemId: itemIdOf(shift, THREAD_CODE),
        lotTracked: true,
        expiryRequired: false,
        handlingUnitTracked: false,
      },
    });
  }

  /** Orders ten pieces of each item and drafts a receipt that counts them all, each with its lot code. */
  async function draftOf(
    shift: InspectionShift,
    received: readonly { itemCode: string; lotCode: string | null }[],
  ) {
    const { supplier } = await firstSeededOrder(step, shift);
    const order = await confirmedOrder(step, shift, {
      supplierId: supplier.id,
      itemIds: received.map(({ itemCode }) => itemIdOf(shift, itemCode)),
      quantityPerLine: PIECES,
    });
    return saveDraftReceipt(shift, {
      bearer: shift.clerk,
      supplierId: supplier.id,
      expectedReceiptId: null,
      lines: received.map(({ lotCode }, index) => ({
        lineId: null,
        purchaseOrderLineId: order.lines[index]?.lineId,
        countedQuantity: PIECES,
        toLocationId: locationIdOf(shift, 'QUA-01'),
        lot: lotCode === null ? null : { code: lotCode, attributes: [] },
        units: [],
        discrepancies: [],
      })),
    });
  }

  /** One confirm: sent twice it is the same command, and a refusal can be read from its answer. */
  function confirmRequestOf(
    shift: InspectionShift,
    draft: { goodsReceiptId: string; version: number },
  ) {
    return {
      method: 'POST' as const,
      path: `${RECEIPTS_PATH}/${draft.goodsReceiptId}/confirm`,
      bearer: shift.clerk,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId: draft.goodsReceiptId,
        expectedVersion: draft.version,
      },
    };
  }

  async function receiveThread(shift: InspectionShift, lotCode: string | null): Promise<string> {
    const draft = await draftOf(shift, [{ itemCode: THREAD_CODE, lotCode }]);
    await confirmReceipt(shift, shift.clerk, draft);
    return draft.goodsReceiptId;
  }

  async function threadStock(shift: InspectionShift): Promise<StockLine[]> {
    const page = await step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?itemId=${itemIdOf(shift, THREAD_CODE)}`,
      bearer: shift.storekeeper,
    });
    return stockPageSchema.parse(page).rows;
  }

  async function movementIdsOf(shift: InspectionShift, itemCode: string): Promise<string[]> {
    const page = await step(shift, {
      method: 'GET',
      path: `/v1/inventory/ledger?itemId=${itemIdOf(shift, itemCode)}`,
      bearer: shift.storekeeper,
    });
    return ledgerPageSchema.parse(page).rows.map(({ movementId }) => movementId);
  }

  async function readReceipt(shift: InspectionShift, goodsReceiptId: string) {
    const receipt = await step(shift, {
      method: 'GET',
      path: `${RECEIPTS_PATH}/${goodsReceiptId}`,
      bearer: shift.clerk,
    });
    return goodsReceiptDetailSchema.parse(receipt);
  }

  async function threadRequests(shift: InspectionShift): Promise<WorklistRow[]> {
    const page = await step(shift, {
      method: 'GET',
      path: '/v1/quality/worklist',
      bearer: shift.inspector,
    });
    return worklistPageSchema.parse(page).rows.filter(({ item }) => item.code === THREAD_CODE);
  }

  async function releaseThread(shift: InspectionShift): Promise<void> {
    const [request] = await threadRequests(shift);
    if (!request) {
      throw new Error('#1407 expected an inspection request for the thread');
    }
    await step(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${request.requestId}/disposition`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        requestId: request.requestId,
        expectedRequestVersion: request.version,
        action: 'release',
        reason: null,
      },
    });
  }

  it('#1407 TC1 keeps the lot of the line on the stock', async () => {
    const shift = await startShift();
    await trackThreadByLot(shift);

    await receiveThread(shift, LOT_CODE);

    expect(await threadStock(shift)).toEqual([
      expect.objectContaining({
        lot: expect.objectContaining({ code: LOT_CODE }),
        onHand: PIECES,
        status: 'quality_hold',
      }),
    ]);
  });

  it('#1407 TC2 keeps no lot on the stock of an item not tracked by lot, only on the receipt and its inspection request', async () => {
    const shift = await startShift();

    const withLot = await receiveThread(shift, LOT_CODE);
    const withoutLot = await receiveThread(shift, null);

    const stock = await threadStock(shift);
    expect(stock).toHaveLength(1);
    expect(stock[0]).toMatchObject({ lot: null, onHand: { value: '20' } });
    expect((await readReceipt(shift, withLot)).lines[0]?.lot?.code).toBe(LOT_CODE);
    const plainReceipt = await readReceipt(shift, withoutLot);
    expect(plainReceipt.lines[0]?.lot).toBeNull();
    const lotCodes = (await threadRequests(shift)).map(({ lot }) => lot.code);
    expect(lotCodes).toHaveLength(2);
    expect(lotCodes).toEqual(expect.arrayContaining([LOT_CODE, `${plainReceipt.number}-1`]));
  });

  it('#1407 TC3 refuses a line with no lot code, names it, and leaves the receipt a draft with nothing posted', async () => {
    const shift = await startShift();
    await trackThreadByLot(shift);
    const draft = await draftOf(shift, [
      { itemCode: BUTTON_CODE, lotCode: null },
      { itemCode: THREAD_CODE, lotCode: null },
    ]);
    const buttonMovementsBefore = await movementIdsOf(shift, BUTTON_CODE);

    const answer = await attempt(shift, confirmRequestOf(shift, draft));

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(trackingErrors.lotRequired.code);
    expect(answer.body.fields).toEqual([
      { field: 'lines.1.lot', message: `${trackingErrors.lotRequired.message} (line 2)` },
    ]);
    expect(await readReceipt(shift, draft.goodsReceiptId)).toMatchObject({
      status: 'draft',
      number: null,
    });
    expect(await movementIdsOf(shift, THREAD_CODE)).toEqual([]);
    expect(await movementIdsOf(shift, BUTTON_CODE)).toEqual(buttonMovementsBefore);
  });

  it('#1407 TC4 keeps the lot of the line on the stock of every handling unit', async () => {
    const shift = await startShift();
    await receiveMarkedCartons(host, shift, {
      cartonCount: 3,
      cartonPieces: '10',
      linePieces: '30',
      keptInUnits: true,
      trackedByLot: true,
      lotCode: LOT_CODE,
      placeCode: 'QUA-01',
    });

    const stock = await threadStock(shift);

    expect(stock).toHaveLength(3);
    expect(new Set(stock.map(({ handlingUnit }) => handlingUnit?.id)).size).toBe(3);
    expect(stock.map(({ lot }) => lot?.code)).toEqual([LOT_CODE, LOT_CODE, LOT_CODE]);
  });

  it('#1407 TC5 puts two receipts of the same item and lot code on one lot', async () => {
    const shift = await startShift();
    await trackThreadByLot(shift);

    await receiveThread(shift, LOT_CODE);
    const [afterFirst] = await threadStock(shift);
    await receiveThread(shift, LOT_CODE);

    const stock = await threadStock(shift);
    expect(stock).toHaveLength(1);
    expect(stock[0]).toMatchObject({ lot: { id: afterFirst?.lot?.id }, onHand: { value: '20' } });
  });

  it('#1407 TC6 makes the stock of the lot available when quality releases it', async () => {
    const shift = await startShift();
    await trackThreadByLot(shift);
    await receiveThread(shift, LOT_CODE);
    const [held] = await threadStock(shift);
    expect(held).toMatchObject({ status: 'quality_hold', lot: { code: LOT_CODE } });

    await releaseThread(shift);

    expect(await threadStock(shift)).toEqual([
      expect.objectContaining({ status: 'available', lot: held?.lot, onHand: PIECES }),
    ]);
  });

  it('#1407 TC7 posts the stock once when the same confirm is sent twice', async () => {
    const shift = await startShift();
    await trackThreadByLot(shift);
    const draft = await draftOf(shift, [{ itemCode: THREAD_CODE, lotCode: LOT_CODE }]);
    const confirm = confirmRequestOf(shift, draft);

    const first = await step(shift, confirm);
    const second = await step(shift, confirm);

    expect(second).toEqual(first);
    expect(await movementIdsOf(shift, THREAD_CODE)).toHaveLength(1);
    expect(await threadStock(shift)).toEqual([expect.objectContaining({ onHand: PIECES })]);
  });

  const TWO_CARTONS = {
    cartonCount: 2,
    cartonPieces: '10',
    linePieces: '20',
    keptInUnits: true,
    placeCode: 'QUA-01',
  };

  it('#1416 TC2 keeps the lot each package declares on the stock of its unit', async () => {
    const shift = await startShift();

    await receiveMarkedCartons(host, shift, {
      ...TWO_CARTONS,
      trackedByLot: true,
      cartonLotCodes: ['L-7', 'L-9'],
    });

    const lotCodes = (await threadStock(shift)).map(({ lot }) => lot?.code);
    expect(lotCodes).toHaveLength(2);
    expect(lotCodes).toEqual(expect.arrayContaining(['L-7', 'L-9']));
  });

  it('#1643 TC1 TC6 opens one request for a line of two lots, and lists both with the units of each', async () => {
    const shift = await startShift();

    const draft = await draftMarkedCartons(host, shift, {
      ...TWO_CARTONS,
      trackedByLot: true,
      lotCode: 'L-7',
      cartonLotCodes: ['L-7', 'L-9'],
    });
    await confirmReceipt(shift, shift.approver, draft);

    const { number } = await readReceipt(shift, draft.goodsReceiptId);
    const unitsByLot = new Map(
      (await threadStock(shift)).map(({ lot, handlingUnit }) => [lot?.code, handlingUnit?.code]),
    );
    const requests = await threadRequests(shift);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.lot.code).toBe(`${number}-1`);
    expect(requests[0]?.lots).toEqual([
      { code: 'L-7', quantity: PIECES, handlingUnitCodes: [unitsByLot.get('L-7')] },
      { code: 'L-9', quantity: PIECES, handlingUnitCodes: [unitsByLot.get('L-9')] },
    ]);
  });

  it.each([
    ['names no lot', {}],
    ['names another', { lotCode: 'L-9' }],
  ])('#1643 TC2 names the one lot of all the units when their line %s', async (_name, line) => {
    const shift = await startShift();

    await receiveMarkedCartons(host, shift, {
      ...TWO_CARTONS,
      ...line,
      trackedByLot: true,
      cartonLotCodes: ['L-7', 'L-7'],
    });

    const requests = await threadRequests(shift);
    expect(requests.map(({ lot }) => lot.code)).toEqual(['L-7']);
    expect(requests[0]?.lots).toBeUndefined();
  });

  it('#1643 TC3 lists no lots for an item not tracked by lot, whatever its packages declare', async () => {
    const shift = await startShift();

    await receiveMarkedCartons(host, shift, {
      ...TWO_CARTONS,
      lotCode: LOT_CODE,
      cartonLotCodes: ['L-7', 'L-9'],
    });

    const requests = await threadRequests(shift);
    expect(requests.map(({ lot }) => lot.code)).toEqual([LOT_CODE]);
    expect(requests[0]?.lots).toBeUndefined();
  });

  it('#1643 TC4 opens no second request when the same confirm of two lots is sent twice', async () => {
    const shift = await startShift();
    const draft = await draftMarkedCartons(host, shift, {
      ...TWO_CARTONS,
      trackedByLot: true,
      cartonLotCodes: ['L-7', 'L-9'],
    });
    const confirm = { ...confirmRequestOf(shift, draft), bearer: shift.approver };

    const first = await step(shift, confirm);
    const second = await step(shift, confirm);

    expect(second).toEqual(first);
    expect(await threadRequests(shift)).toHaveLength(1);
  });

  it('#1416 TC4 keeps no lot on the units of an item not tracked by lot, whatever their packages declare', async () => {
    const shift = await startShift();

    await receiveMarkedCartons(host, shift, { ...TWO_CARTONS, cartonLotCodes: ['L-7', 'L-9'] });

    expect((await threadStock(shift)).map(({ lot }) => lot)).toEqual([null, null]);
  });

  it('#1416 TC5 refuses a unit with a lot code neither on its package nor on its line, naming the line', async () => {
    const shift = await startShift();

    await expect(
      receiveMarkedCartons(host, shift, {
        ...TWO_CARTONS,
        trackedByLot: true,
        cartonLotCodes: ['L-7'],
      }),
    ).rejects.toThrow(/422.*lot_required.*lines\.0\.lot.*line 1/);

    expect(await threadStock(shift)).toEqual([]);
  });
});
