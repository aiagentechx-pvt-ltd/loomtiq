import 'reflect-metadata';
import { permissionKey } from '@loomtiq/auth';
import {
  dispatchResultSchema,
  dispatchSheetSchema,
  goodsReceiptDetailSchema,
  goodsReceiptResultSchema,
  ledgerPageSchema,
  pickOrderSchema,
  stockPageSchema,
  trackingErrors,
  worklistPageSchema,
  shelfLifeErrors,
  type LifeSpan,
  type StockLine,
  type WorklistRow,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { addDaysToBusinessDate, addMonthsToBusinessDate } from '@loomtiq/periods';
import { recordDispatchGateOutCommand } from '@loomtiq/shipping';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { and, eq } from 'drizzle-orm';
import { commandCaller, freshCatalogue } from '../demo/seed-context';
import { buildModulePorts } from '../modules/ports';
import { shippingPorts } from '../modules/shipping-ports';
import { registeredPermissions } from '../permissions';
import { shelfLifeRulesPort } from '../settings/shelf-life';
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

/** How long the lots of the item last, and the life they need left at receipt. */
interface LotLife {
  shelfLife?: LifeSpan;
  receiptMinimumLife?: LifeSpan;
}

interface LotDates {
  manufactureDate?: string;
  expiryDate?: string;
}

/** The demo inspects its thread, so every receipt of it lands on hold with an inspection request. */
describe('#1407 a lot from its goods receipt to the gate through the host', () => {
  const host = useInspectionHost(database);
  const { attempt, step, startShift, saveDraftReceipt, confirmReceipt } = host;

  function itemIdOf(shift: InspectionShift, itemCode: string): string {
    const itemId = shift.seeded.itemIds[itemCode];
    if (!itemId) {
      throw new Error(`The demo seeded no item ${itemCode}.`);
    }
    return itemId;
  }

  async function trackThreadByLot(shift: InspectionShift, life: LotLife = {}): Promise<void> {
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
        ...life,
      },
    });
  }

  /** Orders ten pieces of each item and drafts a receipt that counts them all, each with its lot code. */
  async function draftOf(
    shift: InspectionShift,
    received: readonly { itemCode: string; lotCode: string | null; dates?: LotDates }[],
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
      lines: received.map(({ lotCode, dates }, index) => ({
        lineId: null,
        purchaseOrderLineId: order.lines[index]?.lineId,
        countedQuantity: PIECES,
        toLocationId: locationIdOf(shift, 'QUA-01'),
        lot: lotCode === null ? null : { code: lotCode, attributes: [], ...dates },
        units: [],
        discrepancies: [],
      })),
    });
  }

  /** One confirm: sent twice it is the same command, and a refusal can be read from its answer. */
  function confirmRequestOf(
    shift: InspectionShift,
    draft: { goodsReceiptId: string; version: number },
    changes: { shortLifeConfirmedLineIds?: readonly string[] } = {},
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
        ...changes,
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

  /** A lot of thread with twelve days left, of an item that needs fifteen left at receipt. */
  async function draftShortLifeThread(shift: InspectionShift) {
    await trackThreadByLot(shift, { receiptMinimumLife: { amount: 15, unit: 'day' } });
    const expiryDate = addDaysToBusinessDate(shift.seeded.businessDate, 12);
    const draft = await draftOf(shift, [
      { itemCode: BUTTON_CODE, lotCode: null },
      { itemCode: THREAD_CODE, lotCode: LOT_CODE, dates: { expiryDate } },
    ]);
    const lineId = (await readReceipt(shift, draft.goodsReceiptId)).lines[1]?.lineId;
    if (!lineId) {
      throw new Error('the draft needs a thread line');
    }
    return { draft, lineId, expiryDate };
  }

  /** The expiry dates of the thread a person may pick. */
  async function threadExpiryDates(shift: InspectionShift) {
    const pickOrder = await step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock/pick-order?itemId=${itemIdOf(shift, THREAD_CODE)}`,
      bearer: shift.storekeeper,
    });
    return pickOrderSchema.parse(pickOrder).rows.map(({ expiryDate }) => expiryDate);
  }

  async function shortLifeAudit(shift: InspectionShift, movementId: string) {
    const auth = { ...shift.ownerIdentity, assignment: { level: 'corporate' as const } };
    return withScopedTransaction(database.app, auth, database.resolver, (tx) =>
      tx
        .select({ after: auditEntryProbe.afterValue })
        .from(auditEntryProbe)
        .where(
          and(
            eq(auditEntryProbe.entityId, movementId),
            eq(auditEntryProbe.fieldName, 'short_life_confirmed'),
          ),
        ),
    );
  }

  it('#1554 TC1 works out the expiry date of the lot from the manufacture date of the line', async () => {
    const shift = await startShift();
    await trackThreadByLot(shift, { shelfLife: { amount: 24, unit: 'month' } });
    const manufactureDate = addDaysToBusinessDate(shift.seeded.businessDate, -5);
    const draft = await draftOf(shift, [
      { itemCode: THREAD_CODE, lotCode: LOT_CODE, dates: { manufactureDate } },
    ]);

    await confirmReceipt(shift, shift.clerk, draft);
    await releaseThread(shift);

    expect(await threadExpiryDates(shift)).toEqual([addMonthsToBusinessDate(manufactureDate, 24)]);
  });

  it('#1554 TC2 keeps the expiry date the line states', async () => {
    const shift = await startShift();
    await trackThreadByLot(shift);
    const expiryDate = addDaysToBusinessDate(shift.seeded.businessDate, 90);
    const draft = await draftOf(shift, [
      { itemCode: THREAD_CODE, lotCode: LOT_CODE, dates: { expiryDate } },
    ]);

    await confirmReceipt(shift, shift.clerk, draft);
    await releaseThread(shift);

    expect(await threadExpiryDates(shift)).toEqual([expiryDate]);
  });

  it('#1554 TC3 refuses a short-life line nobody confirmed, names the receipt line, and leaves the receipt a draft', async () => {
    const shift = await startShift();
    const { draft, expiryDate } = await draftShortLifeThread(shift);

    const answer = await attempt(shift, confirmRequestOf(shift, draft));

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(shelfLifeErrors.receiptLifeTooShort.code);
    expect(answer.body.fields).toEqual([
      {
        field: 'lines.1.shortLifeConfirmed',
        message: `${shelfLifeErrors.receiptLifeTooShort.message} (${LOT_CODE}, ${expiryDate}, 12 days left)`,
      },
    ]);
    expect(await readReceipt(shift, draft.goodsReceiptId)).toMatchObject({
      status: 'draft',
      number: null,
    });
    expect(await threadStock(shift)).toEqual([]);
  });

  it('#1554 TC4 #1554 TC8 posts a confirmed short-life line, warns of it by its receipt line, and audits the confirmation', async () => {
    const shift = await startShift();
    const { draft, lineId, expiryDate } = await draftShortLifeThread(shift);
    const confirmed = confirmRequestOf(shift, draft, { shortLifeConfirmedLineIds: [lineId] });

    const result = goodsReceiptResultSchema.parse(await step(shift, confirmed));

    expect(result.shortLifeWarnings).toEqual([
      { lineNumber: 2, lotCode: LOT_CODE, expiryDate, daysLeft: 12 },
    ]);
    expect(await shortLifeAudit(shift, result.movementId ?? '')).toEqual([{ after: '2' }]);
  });

  it('#1554 TC7 posts a confirmed short-life line once when the same confirm is sent twice', async () => {
    const shift = await startShift();
    const { draft, lineId } = await draftShortLifeThread(shift);
    const confirmed = confirmRequestOf(shift, draft, { shortLifeConfirmedLineIds: [lineId] });

    const first = await step(shift, confirmed);

    expect(await step(shift, confirmed)).toEqual(first);
    expect(await movementIdsOf(shift, THREAD_CODE)).toHaveLength(1);
  });

  /** A dispatch takes stock from a store, not from the quality place. */
  async function putInStore(shift: InspectionShift): Promise<void> {
    const [thread] = await threadStock(shift);
    await step(shift, {
      method: 'POST',
      path: '/v1/inventory/movements/transfer',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        lines: [
          {
            stockKeyId: thread?.stockKeyId,
            quantity: PIECES,
            toLocationId: locationIdOf(shift, 'FG-01'),
          },
        ],
      },
    });
  }

  /** A ready dispatch of thread whose lot may be used for twelve more days. */
  async function dispatchDatedThread(shift: InspectionShift) {
    await trackThreadByLot(shift);
    const lastDay = addDaysToBusinessDate(shift.seeded.businessDate, 12);
    const draft = await draftOf(shift, [
      { itemCode: THREAD_CODE, lotCode: LOT_CODE, dates: { expiryDate: lastDay } },
    ]);
    await confirmReceipt(shift, shift.clerk, draft);
    await releaseThread(shift);
    await putInStore(shift);
    const [thread] = await threadStock(shift);
    const created = await step(shift, {
      method: 'POST',
      path: '/v1/shipping/dispatches',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        customerName: 'Customer A',
        customerReference: 'ORD-0001',
        vehicleRef: 'TRK-4471',
        driverName: 'Driver A',
        lines: [{ kind: 'stock', stockKeyId: thread?.stockKeyId, quantity: PIECES }],
      },
    });
    const { dispatchId } = dispatchResultSchema.parse(created);
    return { dispatchId, firstExpiredDay: addDaysToBusinessDate(lastDay, 1) };
  }

  /**
   * Runs the command, not the route: the route reads one real date, and here the day shipping judges
   * on and the day inventory judges on differ, as when midnight passes between them.
   */
  async function gateOutOn(
    shift: InspectionShift,
    dispatchId: string,
    days: { ofDispatch: string; ofInventory: string },
  ) {
    const resolver = orgScopeResolver(database.app);
    const { inventory, settings } = buildModulePorts({ db: database.app, resolver });
    const caller = await commandCaller({
      db: database.app,
      catalogue: freshCatalogue(),
      resolver,
      auth: { ...shift.ownerIdentity, assignment: { level: 'corporate' } },
      granted: new Set(registeredPermissions.map(permissionKey)),
      actorLabel: 'Owner',
    });
    const gateOut = recordDispatchGateOutCommand({
      branchId: shift.branchId,
      ports: shippingPorts(
        { ...inventory, branchToday: () => Promise.resolve(days.ofInventory) },
        shelfLifeRulesPort(settings),
      ),
      businessDate: days.ofDispatch,
    });
    return executeCommand(caller, gateOut, {
      commandId: uuidv7(),
      businessDate: days.ofDispatch,
      dispatchId,
    });
  }

  it.each([
    { judge: 'the dispatch', lateDay: 'ofDispatch' },
    { judge: 'inventory', lateDay: 'ofInventory' },
  ])(
    '#1557 TC2 a lot that expired since the dispatch was made is refused at gate-out by $judge, and nothing ships',
    async ({ lateDay }) => {
      const shift = await startShift();
      const { dispatchId, firstExpiredDay } = await dispatchDatedThread(shift);
      const today = shift.seeded.businessDate;

      const gateOut = gateOutOn(shift, dispatchId, {
        ofDispatch: today,
        ofInventory: today,
        [lateDay]: firstExpiredDay,
      });

      await expect(gateOut).rejects.toMatchObject({
        refusal: shelfLifeErrors.stockExpired,
        fields: [{ field: 'dispatchId', message: expect.stringContaining(LOT_CODE) }],
      });
      const sheet = await step(shift, {
        method: 'GET',
        path: `/v1/shipping/dispatches/${dispatchId}`,
        bearer: shift.owner,
      });
      expect(dispatchSheetSchema.parse(sheet).status).toBe('ready');
      expect(await threadStock(shift)).toEqual([expect.objectContaining({ onHand: PIECES })]);
    },
  );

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
