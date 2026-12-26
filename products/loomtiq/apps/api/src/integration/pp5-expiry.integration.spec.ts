import 'reflect-metadata';
import { describeLots, describeStockLife } from '@loomtiq/inventory';
import { addDaysToBusinessDate, addMonthsToBusinessDate } from '@loomtiq/periods';
import { useTestDatabase } from '@loomtiq/testing';
import { BULK_ITEM, FINISHED_ITEM } from '../demo/seed-paints-data';
import {
  decide,
  fillPacks,
  inspectBatch,
  onlyRequestOf,
  reportBulk,
  TOO_THIN,
} from './paints-batch-support';
import { readStock, releaseBatch, usePaintsPlant, type Plant } from './paints-host-support';

const database = useTestDatabase();
const LOT_CODE = 'BATCH-0005';
/** The shelf life that the demo gives the bulk and the cans. */
const SHELF_LIFE_MONTHS = 24;

describe('PP5 the dates of a batch and its cans', () => {
  const startPlant = usePaintsPlant(database);

  /** The lot of an item in stock with its dates, which no list of stock gives. */
  async function lotOf(plant: Plant, itemCode: string) {
    const stock = (await readStock(plant, itemCode)).find(({ lot }) => lot?.code === LOT_CODE);
    if (!stock?.lot) {
      throw new Error(`There is no ${itemCode} of lot ${LOT_CODE} in stock.`);
    }
    const { stockKeyId, lot } = stock;
    return plant.readDatabase(async (tx) => ({
      code: lot.code,
      manufactureDate: (await describeLots(tx, [lot.id])).get(lot.id)?.manufactureDate,
      expiryDate: (await describeStockLife(tx, [stockKeyId])).get(stockKeyId)?.expiryDate,
    }));
  }

  /** Bulk made yesterday that failed its test, so that more of the same lot can follow today. */
  async function adjustYesterdaysBatch() {
    const plant = await startPlant();
    const { businessDate } = plant.seeded;
    const madeOn = addDaysToBusinessDate(businessDate, -1);
    const { orderId } = await releaseBatch(plant, {
      kilos: '1000',
      packs: { 'WHITE-1L': '10' },
    });
    const batch = { orderId, lotCode: LOT_CODE };
    const first = await reportBulk(plant, { ...batch, kilos: '1000', businessDate: madeOn });
    await inspectBatch(plant, onlyRequestOf(first), TOO_THIN);
    await decide(plant, onlyRequestOf(first), 'adjust');
    return { plant, batch, madeOn };
  }

  async function finishBatch(plant: Plant, batch: { orderId: string; lotCode: string }) {
    const second = await reportBulk(plant, { ...batch, kilos: '20' });
    await inspectBatch(plant, onlyRequestOf(second));
    await decide(plant, onlyRequestOf(second), 'release');
  }

  it('PP5 TC1, TC2 a can has the lot code and date of its batch, and ends 24 months after it was made', async () => {
    const { plant, batch, madeOn } = await adjustYesterdaysBatch();
    await finishBatch(plant, batch);
    await fillPacks(plant, {
      ...batch,
      fillings: [{ variantCode: 'WHITE-1L', count: '10', kilos: '12.5' }],
    });

    const can = await lotOf(plant, FINISHED_ITEM);
    expect(can).toEqual({
      code: LOT_CODE,
      manufactureDate: madeOn,
      expiryDate: addMonthsToBusinessDate(madeOn, SHELF_LIFE_MONTHS),
    });
    expect(can).toEqual(await lotOf(plant, BULK_ITEM));
  });

  it('PP5 TC3 a later report onto the lot changes none of its dates', async () => {
    const { plant, batch, madeOn } = await adjustYesterdaysBatch();
    const before = await lotOf(plant, BULK_ITEM);
    await finishBatch(plant, batch);

    expect(before).toEqual({
      code: LOT_CODE,
      manufactureDate: madeOn,
      expiryDate: addMonthsToBusinessDate(madeOn, SHELF_LIFE_MONTHS),
    });
    expect(await lotOf(plant, BULK_ITEM)).toEqual(before);
  });
});
