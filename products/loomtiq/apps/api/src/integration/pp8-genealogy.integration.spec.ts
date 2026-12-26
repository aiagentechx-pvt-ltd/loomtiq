import 'reflect-metadata';
import {
  inventoryReadPaths,
  productionFloorPaths,
  type DispenseResult,
  type LotInputs,
  type ProductionOrderPosting,
} from '@loomtiq/contracts';
import { useTestDatabase } from '@loomtiq/testing';
import { BULK_ITEM, FINISHED_ITEM } from '../demo/seed-paints-data';
import { dispense, fillPacks, makeReleasedBatch } from './paints-batch-support';
import {
  readOrder,
  readStock,
  releaseBatch,
  usePaintsPlant,
  type Plant,
} from './paints-host-support';

const database = useTestDatabase();
const LOT_CODE = 'BATCH-0005';
/** What the test dispenses to a batch of 100 kg, in the order of the lot codes. */
const DISPENSED = [
  { itemCode: 'RM-CALCIUM', kilos: '14', lotCode: 'CAL-LOT-1' },
  { itemCode: 'RM-COALESCENT', kilos: '2', lotCode: 'COA-LOT-1' },
  { itemCode: 'RM-EMULSION', kilos: '38', lotCode: 'EMU-LOT-1' },
  { itemCode: 'RM-TITANIUM', kilos: '12', lotCode: 'TIO-LOT-1' },
  { itemCode: 'RM-TITANIUM', kilos: '10', lotCode: 'TIO-LOT-2' },
];
const materialLots = DISPENSED.map(({ itemCode, lotCode }) => ({ itemCode, lotCode }));

describe('PP8 what a can was made of', () => {
  const startPlant = usePaintsPlant(database);

  /** A batch whose materials were dispensed; returns the dispensings in order. */
  async function makeBatch() {
    const plant = await startPlant();
    const { orderId } = await releaseBatch(plant, { kilos: '100', packs: { 'WHITE-1L': '10' } });
    const dispensings: DispenseResult[] = [];
    for (const material of DISPENSED) {
      dispensings.push(await dispense(plant, { orderId, ...material }));
    }
    await makeReleasedBatch(plant, { orderId, lotCode: LOT_CODE, kilos: '100' });
    return { plant, orderId, dispensings };
  }

  /** The lots that went into the new lot of an item, in the order of the lot codes. */
  async function inputLotsOf(plant: Plant, itemCode: string) {
    const stock = await readStock(plant, itemCode);
    const lotId = stock.find(({ lot }) => lot?.code === LOT_CODE)?.lot?.id;
    if (lotId === undefined) {
      throw new Error(`There is no ${itemCode} of lot ${LOT_CODE} in stock.`);
    }
    const path = inventoryReadPaths.lotInputs.replace('{lotId}', lotId);
    const { inputs } = await plant.as('MGR-1').get<LotInputs>(path);
    return inputs
      .flatMap(({ item, lot }) =>
        lot === null ? [] : [{ itemCode: item.code, lotCode: lot.code }],
      )
      .sort((left, right) => left.lotCode.localeCompare(right.lotCode));
  }

  it('PP8 TC1 the lot of a can names the batch lot it was filled from', async () => {
    const { plant, orderId } = await makeBatch();
    await fillPacks(plant, {
      orderId,
      lotCode: LOT_CODE,
      fillings: [{ variantCode: 'WHITE-1L', count: '10', kilos: '12.5' }],
    });

    expect(await inputLotsOf(plant, FINISHED_ITEM)).toContainEqual({
      itemCode: BULK_ITEM,
      lotCode: LOT_CODE,
    });
  });

  it('PP8 TC2 the batch lot names every material lot that was dispensed', async () => {
    const { plant } = await makeBatch();

    expect(await inputLotsOf(plant, BULK_ITEM)).toEqual(materialLots);
  });

  it('PP8 TC3 a reversed dispensing leaves the inputs and stays in the history', async () => {
    const { plant, orderId, dispensings } = await makeBatch();
    // A dispensing from the store issues the stock first and consumes it with its last movement.
    const consumedBy = dispensings.at(-1)?.movementIds.at(-1);
    if (consumedBy === undefined) {
      throw new Error('The last dispensing posted nothing.');
    }
    await plant.as('MGR-1').post(productionFloorPaths.reversePosting, {
      businessDate: plant.seeded.businessDate,
      orderId,
      movementId: consumedBy,
      reasonCode: 'wrong_stock',
    });

    expect(await inputLotsOf(plant, BULK_ITEM)).toEqual(materialLots.slice(0, -1));
    const { postings } = await readOrder(plant, orderId);
    const reversed = postings.find(({ movementId }) => movementId === consumedBy);
    expect(reversed?.reversedBy).toEqual(expect.any(String));
    expect(postings).toContainEqual(
      expect.objectContaining<Partial<ProductionOrderPosting>>({ reversalOf: consumedBy }),
    );
  });
});
