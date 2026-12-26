import 'reflect-metadata';
import {
  allocationPaths,
  dispatchPaths,
  materialRequestPaths,
  type AllocationProposal,
  type RaiseMaterialRequestResult,
} from '@loomtiq/contracts';
import { useTestDatabase } from '@loomtiq/testing';
import { FINISHED_ITEM } from '../demo/seed-paints-data';
import {
  itemIdOf,
  pieces,
  placeIdOf,
  readStock,
  usePaintsPlant,
  variantIdOf,
  type Plant,
} from './paints-host-support';

const database = useTestDatabase();
const PACK_SIZE = 'WHITE-1L';
/** The four lots of cans in the demo, by the day they end. */
const EXPIRED = 'BATCH-0001';
const UNDER_SIX_MONTHS_LEFT = 'BATCH-0002';
const NEXT_TO_END = 'BATCH-0003';
const FRESH = 'BATCH-0004';

describe('PP6 cans leave in the order they end', () => {
  const startPlant = usePaintsPlant(database);

  async function cansOf(plant: Plant, lotCode: string) {
    const cans = (await readStock(plant, FINISHED_ITEM)).find(({ lot }) => lot?.code === lotCode);
    if (cans === undefined) {
      throw new Error(`There are no cans of ${lotCode} in stock.`);
    }
    return cans;
  }

  /** What the store in-charge is offered for a request, by lot. */
  async function proposeFor(plant: Plant, count: string) {
    const { businessDate } = plant.seeded;
    const { lineIds } = await plant
      .as('PLAN-1')
      .post<RaiseMaterialRequestResult>(materialRequestPaths.requests, {
        businessDate,
        neededBy: businessDate,
        toLocationId: placeIdOf(plant, 'PRD-01'),
        lines: [
          {
            itemId: itemIdOf(plant, FINISHED_ITEM),
            variantId: variantIdOf(plant, PACK_SIZE),
            quantity: pieces(count),
          },
        ],
      });
    const path = `${allocationPaths.proposal}?requestLineIds=${lineIds.join(',')}`;
    const { lines } = await plant.as('STORE-2').get<AllocationProposal>(path);
    const stock = await readStock(plant, FINISHED_ITEM);
    const lotCodeOf = (stockKeyId: string) =>
      stock.find((row) => row.stockKeyId === stockKeyId)?.lot?.code;
    return {
      taken: lines.flatMap(({ taken }) =>
        taken.map(({ stockKeyId, quantity }) => ({ lotCode: lotCodeOf(stockKeyId), quantity })),
      ),
      skipped: lines.flatMap(({ skipped }) =>
        skipped.map(({ stockKeyId, reason }) => ({ lotCode: lotCodeOf(stockKeyId), reason })),
      ),
    };
  }

  const dispatchBody = async (plant: Plant, lotCode: string) => ({
    businessDate: plant.seeded.businessDate,
    customerName: 'Demo paint shop',
    customerReference: 'PO-1',
    vehicleRef: 'DHAKA-1234',
    driverName: 'Demo driver',
    lines: [
      {
        kind: 'stock',
        stockKeyId: (await cansOf(plant, lotCode)).stockKeyId,
        quantity: pieces('5'),
      },
    ],
  });

  it('PP6 TC1 allocation takes the lot that ends first, then the next', async () => {
    const plant = await startPlant();

    const { taken } = await proposeFor(plant, '60');

    expect(taken).toEqual([
      { lotCode: UNDER_SIX_MONTHS_LEFT, quantity: pieces('20') },
      { lotCode: NEXT_TO_END, quantity: pieces('30') },
      { lotCode: FRESH, quantity: pieces('10') },
    ]);
  });

  it('PP6 TC2 refuses to dispatch a can with less than 6 months left, and sends one with more', async () => {
    const plant = await startPlant();
    const clerk = plant.as('DISP-1');

    const refused = await clerk.tryPost(
      dispatchPaths.create,
      await dispatchBody(plant, UNDER_SIX_MONTHS_LEFT),
    );
    const sent = await clerk.tryPost(dispatchPaths.create, await dispatchBody(plant, NEXT_TO_END));

    expect(refused.body).toMatchObject({ code: 'dispatch_life_too_short' });
    expect(sent.status).toBe(201);
  });

  it('PP6 TC3 never allocates expired cans, even when the need is not met', async () => {
    const plant = await startPlant();

    const { taken, skipped } = await proposeFor(plant, '100');

    expect(taken).toEqual([
      { lotCode: UNDER_SIX_MONTHS_LEFT, quantity: pieces('20') },
      { lotCode: NEXT_TO_END, quantity: pieces('30') },
      { lotCode: FRESH, quantity: pieces('40') },
    ]);
    expect(skipped).toEqual([{ lotCode: EXPIRED, reason: 'expired' }]);
  });
});
