import 'reflect-metadata';
import {
  inventoryCommandPaths,
  inventoryMovementPaths,
  productionFloorPaths,
  productionOrderPaths,
  qualityCommandPaths,
  qualityReadPaths,
  trackingCommandPaths,
  type WorklistPage,
  type OrderLineResult,
  type ProductionOrderStatusResult,
  type ReportOutputResult,
  type ReverseOrderPostingResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apparelEditionAt, editedApparelPack } from '../modules/edited-pack-support';
import { THREAD_CODE } from './carton-announcement-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';
import {
  dispenseBody,
  itemIdOf,
  MATERIAL_CODE,
  pieces,
  productionSteps,
  SHIRT_CODE,
  today,
} from './production-host-support';
import { rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
/** Not after today at any branch, whatever its time zone. */
const LONG_AGO = '2026-01-01';
const EXTRA_REASON = 'correction';
/** Two items of the demo that are kept loose and need no inspection. */
const LABEL_CODE = 'LBL-CARE-01';
const ZIP_CODE = 'ZIP-NYL-01';
/** 30 four-point holes on one roll are far above every limit of the pack. */
const DEFECTS_THAT_FAIL = Array.from({ length: 30 }, () => 'hole');

/** The apparel pack with one reason for a line beyond the recipe. */
function packWithExtraReason(): string {
  const packRoot = editedApparelPack([]);
  mkdirSync(join(packRoot, 'production'));
  writeFileSync(
    join(packRoot, 'production', 'production-extra-reasons.json'),
    JSON.stringify({ reasons: [{ code: EXTRA_REASON, messageKey: 'pack.sample.correction' }] }),
  );
  return packRoot;
}

describe('#1518 output of production over inventory and quality, through the host', () => {
  const packRoot = packWithExtraReason();
  // With one connection, a command that needs a second one inside its transaction always fails.
  const host = useInspectionHost(database, { edition: apparelEditionAt(packRoot), poolMax: 1 });
  const { attempt } = host;
  const { inspectorWrite, inspectLot, readRun } = rollInspectionSteps(host);
  const {
    startProductionShift,
    ownerOfAnotherTenant,
    post,
    get,
    readOrder,
    orderLineIdOf,
    readRequest,
    movementsOf,
    stockAt,
    stockKeyAt,
    publishRecipe,
    releaseOrder,
  } = productionSteps(database, host);

  afterAll(() => rmSync(packRoot, { recursive: true, force: true }));

  const madeLine = (shift: InspectionShift, itemCode: string, placeCode: string) => ({
    kind: 'made',
    itemId: itemIdOf(shift, itemCode),
    toLocationId: locationIdOf(shift, placeCode),
  });

  const report = (shift: InspectionShift, orderId: string, line: object) =>
    post<ReportOutputResult>(shift, productionFloorPaths.reportOutput, {
      ...today(shift),
      orderId,
      lines: [line],
    });

  const reportLabels = (shift: InspectionShift, orderId: string, quantity: string) =>
    report(shift, orderId, {
      ...madeLine(shift, LABEL_CODE, 'STO-A1'),
      quantity: pieces(quantity),
    });

  const reportThread = (
    shift: InspectionShift,
    orderId: string,
    { quantity, placeCode = 'QUA-01' }: { quantity: string; placeCode?: string },
  ) =>
    report(shift, orderId, {
      ...madeLine(shift, THREAD_CODE, placeCode),
      quantity: pieces(quantity),
      lotCode: 'LOT-1',
    });

  /** An order for thread, which must be inspected and is now tracked by lot. */
  async function releaseThreadOrder(shift: InspectionShift) {
    await post(shift, trackingCommandPaths.trackingDimensions, {
      itemId: itemIdOf(shift, THREAD_CODE),
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
    });
    return releaseOrder(shift, { madeItemCode: THREAD_CODE });
  }

  const releaseLabelOrder = (shift: InspectionShift) =>
    releaseOrder(shift, { madeItemCode: LABEL_CODE });

  /** What names the order at its current version in a command that changes its status. */
  async function currentOrder(shift: InspectionShift, orderId: string) {
    const { version: expectedVersion } = await readOrder(shift, orderId);
    return { orderId, expectedVersion };
  }

  async function requestOf(shift: InspectionShift, requestId: string | undefined) {
    const { rows } = await get<WorklistPage>(shift, qualityReadPaths.worklist);
    const request = rows.find((row) => row.requestId === requestId);
    if (request === undefined) {
      throw new Error(`Inspection request ${requestId} is not on the worklist.`);
    }
    return request;
  }

  async function dispenseFromTheStore(
    shift: InspectionShift,
    { orderLineId, itemCode = MATERIAL_CODE }: { orderLineId: string; itemCode?: string },
  ) {
    const stockKeyId = await stockKeyAt(shift, 'STO-A1', itemCode);
    await post(
      shift,
      productionFloorPaths.dispense,
      dispenseBody(shift, { orderLineId, stockKeyId }),
    );
  }

  /** One person accepts that nothing is dispensed, and another finishes the line. */
  async function finishWithNothingDispensed(shift: InspectionShift, orderLineId: string) {
    await host.step(shift, {
      method: 'POST',
      path: productionFloorPaths.acceptDeviation,
      bearer: shift.approver,
      body: {
        commandId: uuidv7(),
        orderLineId,
        limit: { side: 'lower', quantity: pieces('0') },
        reason: 'Made without buttons',
      },
    });
    await post(shift, productionFloorPaths.finishLine, { orderLineId });
  }

  it('#1518 TC1 opens an inspection for output that must be inspected, and holds the order open', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseThreadOrder(shift);

    const { inspectionRequestIds } = await reportThread(shift, orderId, { quantity: '6' });

    expect(inspectionRequestIds).toHaveLength(1);
    expect(await requestOf(shift, inspectionRequestIds[0])).toMatchObject({
      source: 'production_output',
      item: { code: THREAD_CODE },
      lot: { code: 'LOT-1', quantity: pieces('6.000000') },
      place: { code: 'QUA-01' },
    });
    const refused = await attempt(shift, {
      method: 'POST',
      path: productionOrderPaths.complete,
      bearer: shift.owner,
      body: { commandId: uuidv7(), ...(await currentOrder(shift, orderId)) },
    });
    expect(refused.body).toMatchObject({ code: 'order_output_not_settled' });
  });

  it('#1518 TC2 opens a second inspection for a lot that failed, was adjusted and is reported again, and keeps both runs', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseThreadOrder(shift);
    const first = await reportThread(shift, orderId, { quantity: '6' });
    const firstRequest = await requestOf(shift, first.inspectionRequestIds[0]);
    const failed = await inspectLot(shift, firstRequest, [DEFECTS_THAT_FAIL]);
    expect(failed.lotResult?.verdict).toBe('fail');
    const { requestId } = firstRequest;
    await inspectorWrite(shift, qualityCommandPaths.disposition.replace('{requestId}', requestId), {
      requestId,
      expectedRequestVersion: failed.requestVersion,
      action: 'adjust',
      reason: null,
    });

    const extra = await post<OrderLineResult>(shift, productionFloorPaths.addExtraLine, {
      orderId,
      itemId: itemIdOf(shift, ZIP_CODE),
      quantity: pieces('40'),
      reasonCode: EXTRA_REASON,
    });
    await dispenseFromTheStore(shift, {
      orderLineId: extra.orderLineId,
      itemCode: ZIP_CODE,
    });
    const second = await reportThread(shift, orderId, { quantity: '4' });

    expect(second.inspectionRequestIds).toHaveLength(1);
    const secondRequest = await requestOf(shift, second.inspectionRequestIds[0]);
    expect(secondRequest).toMatchObject({
      source: 'production_output',
      lot: { code: 'LOT-1', quantity: pieces('10.000000') },
    });
    const passed = await inspectLot(shift, secondRequest, []);
    expect(passed.lotResult?.verdict).toBe('pass');
    expect(await readRun(shift, requestId)).toMatchObject({ lotResult: { verdict: 'fail' } });
  });

  it('#1518 TC2 opens no second inspection for stock that was moved while its first one is open', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseThreadOrder(shift);
    await reportThread(shift, orderId, { quantity: '6' });
    const { locationId } = await post<{ locationId: string }>(
      shift,
      inventoryCommandPaths.location,
      {
        parentId: null,
        code: 'QUA-02',
        name: 'Second quarantine bay',
        locationType: 'quality',
      },
    );
    const stockKeyId = await stockKeyAt(shift, 'QUA-01', THREAD_CODE);
    await post(shift, inventoryMovementPaths.transfer, {
      ...today(shift),
      lines: [{ stockKeyId, quantity: pieces('6'), toLocationId: locationId }],
    });

    const second = await reportThread(shift, orderId, { quantity: '4', placeCode: 'INS-01' });

    expect(second.inspectionRequestIds).toHaveLength(1);
    expect(await requestOf(shift, second.inspectionRequestIds[0])).toMatchObject({
      lot: { code: 'LOT-1', quantity: pieces('4.000000') },
    });
  });

  it('#1518 TC3 closes the material request of an order that is completed', async () => {
    const shift = await startProductionShift();
    const { orderId, materialRequestId } = await releaseLabelOrder(shift);
    await finishWithNothingDispensed(shift, await orderLineIdOf(shift, orderId));
    await reportLabels(shift, orderId, '10');

    const completed = await post<ProductionOrderStatusResult>(
      shift,
      productionOrderPaths.complete,
      await currentOrder(shift, orderId),
    );

    expect(completed.status).toBe('completed');
    expect((await readRequest(shift, materialRequestId)).state).toBe('closed');
  });

  it('#1518 TC4 cancels the material request of an order that is cancelled', async () => {
    const shift = await startProductionShift();
    const { orderId, materialRequestId } = await releaseLabelOrder(shift);

    const cancelled = await post<ProductionOrderStatusResult>(shift, productionOrderPaths.cancel, {
      ...(await currentOrder(shift, orderId)),
      reasonCode: 'no_longer_needed',
    });

    expect(cancelled.status).toBe('cancelled');
    expect((await readRequest(shift, materialRequestId)).state).toBe('cancelled');
  });

  it('#1518 TC5 posts the mirror movement when output of an order is reversed', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseLabelOrder(shift);
    const reported = await reportLabels(shift, orderId, '6');
    const [movementId] = reported.movementIds;
    const before = (await stockAt(shift, 'STO-A1', LABEL_CODE))?.onHand;

    const reversed = await post<ReverseOrderPostingResult>(
      shift,
      productionFloorPaths.reversePosting,
      { ...today(shift), orderId, movementId, reasonCode: 'entered_twice' },
    );

    expect(before).toEqual(pieces('6'));
    expect(await stockAt(shift, 'STO-A1', LABEL_CODE)).toBeUndefined();
    expect(await movementsOf(shift, reversed.movementIds)).toMatchObject([
      { reversalOf: movementId, sourceDocument: { type: 'production_order', id: orderId } },
    ]);
  });

  it('#1518 TC6 shows the totals of what was dispensed and reported, less what was reversed', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseLabelOrder(shift);
    await dispenseFromTheStore(shift, { orderLineId: await orderLineIdOf(shift, orderId) });
    await reportLabels(shift, orderId, '6');
    const { movementIds } = await reportLabels(shift, orderId, '3');
    await post(shift, productionFloorPaths.reversePosting, {
      ...today(shift),
      orderId,
      movementId: movementIds[0],
      reasonCode: 'wrong_quantity',
    });

    const { lines, outputs, postings } = await readOrder(shift, orderId);

    expect(lines).toMatchObject([{ dispensed: pieces('40') }]);
    expect(outputs).toMatchObject([{ reported: pieces('6') }]);
    expect((await stockAt(shift, 'STO-A1', LABEL_CODE))?.onHand).toEqual(pieces('6'));
    // The issue and the use of the buttons, two reports and one reversal.
    expect(postings).toHaveLength(5);
  });

  it.each([
    { kept: 'loose', madeItemCode: LABEL_CODE, handlingUnit: null },
    {
      kept: 'in a carton',
      madeItemCode: SHIRT_CODE,
      handlingUnit: { code: 'BOX-1', typeKey: 'carton' },
    },
  ])(
    '#1518 TC6 brings bulk that is kept $kept to the line, packs it and shows both outputs',
    async ({ madeItemCode, handlingUnit }) => {
      const shift = await startProductionShift();
      // Any loose item can stand for the packed one: here a zip uses two pieces of the bulk.
      const zipId = itemIdOf(shift, ZIP_CODE);
      await publishRecipe(shift, {
        madeItemId: zipId,
        usedItemCode: madeItemCode,
        usedPieces: '2',
      });
      const packedOutputs = [{ itemId: zipId, quantity: pieces('5') }];
      const { orderId } = await releaseOrder(shift, { madeItemCode, packedOutputs });
      await report(shift, orderId, {
        ...madeLine(shift, madeItemCode, 'STO-A1'),
        quantity: pieces('10'),
        handlingUnit,
      });

      const { movementIds } = await report(shift, orderId, {
        kind: 'packed',
        itemId: zipId,
        bulk: {
          stockKeyId: await stockKeyAt(shift, 'STO-A1', madeItemCode),
          quantity: pieces('10'),
        },
        materials: [],
        pieces: [{ toLocationId: locationIdOf(shift, 'STO-B1'), quantity: pieces('5') }],
      });

      expect(await movementsOf(shift, movementIds)).toMatchObject([
        { movementType: 'transfer', sourceDocument: { id: orderId } },
        { movementType: 'production', sourceDocument: { id: orderId } },
      ]);
      const { outputs, packingUse } = await readOrder(shift, orderId);
      expect(outputs).toMatchObject([
        { item: { code: madeItemCode }, reported: pieces('10') },
        { item: { code: ZIP_CODE }, reported: pieces('5') },
      ]);
      expect(packingUse).toMatchObject([
        { kind: 'compared', consumed: pieces('10'), loss: pieces('0') },
      ]);
      expect(await stockAt(shift, 'STO-A1', madeItemCode)).toBeUndefined();
    },
  );

  it('#1518 TC7 does not let another tenant reach the order', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseLabelOrder(shift);
    const { movementIds } = await reportLabels(shift, orderId, '6');
    const current = await currentOrder(shift, orderId);
    const stranger = await ownerOfAnotherTenant();
    const commands = [
      {
        path: productionFloorPaths.reportOutput,
        body: {
          businessDate: LONG_AGO,
          orderId,
          lines: [{ ...madeLine(shift, LABEL_CODE, 'STO-A1'), quantity: pieces('4') }],
        },
      },
      { path: productionOrderPaths.complete, body: current },
      {
        path: productionOrderPaths.cancel,
        body: { ...current, reasonCode: 'no_longer_needed' },
      },
      {
        path: productionFloorPaths.reversePosting,
        body: {
          businessDate: LONG_AGO,
          orderId,
          movementId: movementIds[0],
          reasonCode: 'entered_twice',
        },
      },
    ];

    const codes = [];
    for (const { path, body } of commands) {
      const answer = await attempt(stranger, {
        method: 'POST',
        path,
        bearer: stranger.token,
        body: { commandId: uuidv7(), ...body },
      });
      codes.push(answer.body['code']);
    }

    const read = await attempt(stranger, {
      method: 'GET',
      path: productionOrderPaths.detail.replace('{orderId}', orderId),
      bearer: stranger.token,
    });
    expect(read.body).toMatchObject({ code: 'order_not_found' });
    expect(codes).toEqual(commands.map(() => 'order_not_found'));
    expect(await readOrder(shift, orderId)).toMatchObject({ version: current.expectedVersion });
  });
});
