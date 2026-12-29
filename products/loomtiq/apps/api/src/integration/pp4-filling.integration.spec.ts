import 'reflect-metadata';
import { productionOrderPaths } from '@loomtiq/contracts';
import { useTestDatabase } from '@loomtiq/testing';
import { BULK_ITEM, FINISHED_ITEM } from '../demo/seed-paints-data';
import { dispenseAndFinishLines, fillPacks, makeReleasedBatch } from './paints-batch-support';
import {
  kilograms,
  pieces,
  readOrder,
  readStock,
  releaseBatch,
  usePaintsPlant,
  type Plant,
} from './paints-host-support';

const database = useTestDatabase();
const LOT_CODE = 'BATCH-0005';
/** 800 litres in all four sizes. At 1.25 kg a litre that is 1,000 kg; 1,004 kg is drawn. */
const FILLINGS = [
  { variantCode: 'WHITE-1L', count: '100', kilos: '126' },
  { variantCode: 'WHITE-4L', count: '50', kilos: '251' },
  { variantCode: 'WHITE-10L', count: '30', kilos: '376' },
  { variantCode: 'WHITE-20L', count: '10', kilos: '251' },
];

describe('PP4 filling a batch by volume', () => {
  const startPlant = usePaintsPlant(database);

  /** A batch of 1,010 kg, of which 1,004 kg went into 800 litres of packs. */
  async function fillBatch() {
    const plant = await startPlant();
    const packs = Object.fromEntries(
      FILLINGS.map(({ variantCode, count }) => [variantCode, count]),
    );
    const { orderId } = await releaseBatch(plant, { kilos: '1000', packs });
    await makeReleasedBatch(plant, { orderId, lotCode: LOT_CODE, kilos: '1010' });
    await fillPacks(plant, { orderId, lotCode: LOT_CODE, fillings: FILLINGS });
    return { plant, orderId };
  }

  async function completeAndClose(plant: Plant, orderId: string) {
    const steps = [
      { person: 'MGR-1', path: productionOrderPaths.complete },
      { person: 'PLAN-1', path: productionOrderPaths.close },
    ] as const;
    for (const { person, path } of steps) {
      const { version: expectedVersion } = await readOrder(plant, orderId);
      await plant.as(person).post(path, { orderId, expectedVersion });
    }
  }

  const readPlantStock = async (plant: Plant) => [
    ...(await readStock(plant, BULK_ITEM)),
    ...(await readStock(plant, FINISHED_ITEM)),
  ];

  it('PP4 TC1, TC2 800 litres need 1,000 kg by the measured density, and 1,004 kg shows a loss of 4', async () => {
    const { plant, orderId } = await fillBatch();

    expect((await readOrder(plant, orderId)).packingUse).toMatchObject([
      {
        kind: 'compared',
        bulkLot: { code: LOT_CODE },
        expected: kilograms('1000.00'),
        consumed: kilograms('1004'),
        loss: kilograms('4'),
      },
    ]);
  });

  it('PP4 TC3 the cans of every pack size come in as produced', async () => {
    const { plant, orderId } = await fillBatch();

    const { outputs } = await readOrder(plant, orderId);
    const reported = outputs.flatMap(({ variant, reported }) =>
      variant === null ? [] : [{ variantCode: variant.code, reported }],
    );
    expect(reported).toEqual(
      FILLINGS.map(({ variantCode, count }) => ({ variantCode, reported: pieces(count) })),
    );
    const cans = (await readStock(plant, FINISHED_ITEM)).filter(
      ({ lot }) => lot?.code === LOT_CODE,
    );
    expect(cans).toHaveLength(FILLINGS.length);
  });

  it('PP4 TC4 loss and yield show on the closed order and post no stock', async () => {
    const { plant, orderId } = await fillBatch();
    await dispenseAndFinishLines(plant, orderId);
    const stock = await readPlantStock(plant);
    const { postings } = await readOrder(plant, orderId);
    await completeAndClose(plant, orderId);

    const closed = await readOrder(plant, orderId);
    expect(closed).toMatchObject({ status: 'closed', packingUse: [{ loss: kilograms('4') }] });
    expect(closed.outputs[0]).toMatchObject({
      item: { code: BULK_ITEM },
      yield: { value: '101.000000', unit: 'P1' },
    });
    expect(closed.postings).toEqual(postings);
    expect(await readPlantStock(plant)).toEqual(stock);
    // What was drawn left the bulk, and nothing else did.
    expect(stock).toContainEqual(expect.objectContaining({ onHand: kilograms('6') }));
  });
});
