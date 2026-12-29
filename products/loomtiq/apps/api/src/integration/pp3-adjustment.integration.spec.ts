import 'reflect-metadata';
import { productionFloorPaths } from '@loomtiq/contracts';
import { disposition } from '@loomtiq/quality';
import { useTestDatabase } from '@loomtiq/testing';
import { BULK_ITEM } from '../demo/seed-paints-data';
import {
  decide,
  dispense,
  inspectBatch,
  onlyRequestOf,
  readRequest,
  readRun,
  reportBulk,
  TOO_THIN,
} from './paints-batch-support';
import {
  itemIdOf,
  kilograms,
  lineOf,
  readStock,
  releaseBatch,
  usePaintsPlant,
  type Plant,
} from './paints-host-support';

const database = useTestDatabase();
const LOT_CODE = 'BATCH-0005';
const THICKENER = 'RM-THICKENER';

describe('PP3 a batch that fails its test and is adjusted', () => {
  const startPlant = usePaintsPlant(database);

  async function makeBatch() {
    const plant = await startPlant();
    const { orderId } = await releaseBatch(plant, { kilos: '1000' });
    const reported = await reportBulk(plant, { orderId, lotCode: LOT_CODE, kilos: '1000' });
    return { plant, orderId, firstRequestId: onlyRequestOf(reported) };
  }

  async function failAndAdjust() {
    const batch = await makeBatch();
    const run = await inspectBatch(batch.plant, batch.firstRequestId, TOO_THIN);
    await decide(batch.plant, batch.firstRequestId, 'adjust');
    return { ...batch, run };
  }

  /** 20 kg of thickener, where the recipe allows 15.15, reported on the same lot. */
  async function thickenAndReport() {
    const batch = await failAndAdjust();
    const { plant, orderId } = batch;
    await plant.as('MGR-1').post(productionFloorPaths.acceptDeviation, {
      orderLineId: (await lineOf(plant, orderId, THICKENER)).lineId,
      limit: { side: 'upper', quantity: kilograms('20') },
      reason: 'The batch is too thin',
    });
    await dispense(plant, { orderId, itemCode: THICKENER, kilos: '20' });
    const reported = await reportBulk(plant, { orderId, lotCode: LOT_CODE, kilos: '20' });
    return { ...batch, secondRequestId: onlyRequestOf(reported) };
  }

  /** The decisions of the branch, oldest first. No route gives a past decision. */
  const readDecisions = ({ readDatabase }: Plant) =>
    readDatabase(async (tx) =>
      tx
        .select({ requestId: disposition.requestId, action: disposition.action })
        .from(disposition)
        .orderBy(disposition.createdAt),
    );

  it('PP3 TC1 holds the finished batch for its inspection and opens the request', async () => {
    const { plant, firstRequestId } = await makeBatch();

    expect(await readStock(plant, BULK_ITEM)).toMatchObject([
      { status: 'quality_hold', statusReason: 'awaiting_qc', onHand: kilograms('1000') },
    ]);
    expect(await readRequest(plant, firstRequestId)).toMatchObject({
      source: 'production_output',
      state: 'ready',
      lot: { code: LOT_CODE, quantity: { unit: 'KGM' } },
    });
  });

  it('PP3 TC2 keeps the batch on hold when it fails and is to be adjusted', async () => {
    const { plant, run } = await failAndAdjust();

    expect(run.lotResult?.verdict).toBe('fail');
    expect(await readStock(plant, BULK_ITEM)).toMatchObject([
      { status: 'quality_hold', statusReason: 'awaiting_qc', onHand: kilograms('1000') },
    ]);
  });

  it('PP3 TC3 opens a second request when the added quantity is reported on the same lot', async () => {
    const { plant, orderId, firstRequestId, secondRequestId } = await thickenAndReport();

    expect(secondRequestId).not.toBe(firstRequestId);
    expect(await readRequest(plant, secondRequestId)).toMatchObject({
      state: 'ready',
      lot: { code: LOT_CODE },
    });
    expect(await lineOf(plant, orderId, THICKENER)).toMatchObject({
      dispensed: kilograms('20'),
      deviations: [{ side: 'upper', reason: 'The batch is too thin' }],
    });
    expect(await readStock(plant, BULK_ITEM)).toMatchObject([
      { status: 'quality_hold', onHand: kilograms('1020') },
    ]);
  });

  it('#2140 TC5 adds no extra line for a material that the recipe has', async () => {
    const { plant, orderId } = await failAndAdjust();

    const refused = await plant.as('OPR-1').tryPost(productionFloorPaths.addExtraLine, {
      orderId,
      itemId: itemIdOf(plant, THICKENER),
      quantity: kilograms('5'),
      reasonCode: 'adjust_after_failed_test',
    });
    expect(refused.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'itemId' }] });
  });

  it('PP3 TC4, TC5 a passing retest frees the batch, and both runs and decisions stay readable', async () => {
    const { plant, firstRequestId, secondRequestId } = await thickenAndReport();
    await inspectBatch(plant, secondRequestId);
    await decide(plant, secondRequestId, 'release');

    expect(await readStock(plant, BULK_ITEM)).toMatchObject([
      { status: 'available', onHand: kilograms('1020'), lot: { code: LOT_CODE } },
    ]);
    expect(await readRun(plant, firstRequestId)).toMatchObject({ lotResult: { verdict: 'fail' } });
    expect(await readRun(plant, secondRequestId)).toMatchObject({ lotResult: { verdict: 'pass' } });
    expect(await readDecisions(plant)).toEqual([
      { requestId: firstRequestId, action: 'adjust' },
      { requestId: secondRequestId, action: 'release' },
    ]);
  });
});
