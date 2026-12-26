import 'reflect-metadata';
import { productionFloorPaths, type DispenseResult } from '@loomtiq/contracts';
import { useTestDatabase } from '@loomtiq/testing';
import {
  dispenseBody,
  kilograms,
  lineOf,
  readOrder,
  readStock,
  releaseBatch,
  usePaintsPlant,
  type Plant,
} from './paints-host-support';

const database = useTestDatabase();

/** 140 kg on an order of 1,000 kg, with 1 % either way: from 138.6 to 141.4 kg. */
const CALCIUM = 'RM-CALCIUM';
const ABOVE_THE_LIMIT = '145';
const BELOW_THE_LIMIT = '130';

describe('PP2 dispensing within the limits of a line', () => {
  const startPlant = usePaintsPlant(database);

  async function startBatch() {
    const plant = await startPlant();
    const { orderId } = await releaseBatch(plant, { kilos: '1000' });
    return { plant, orderId };
  }

  const calciumBody = (plant: Plant, orderId: string, kilos: string) =>
    dispenseBody(plant, { orderId, itemCode: CALCIUM, kilos });

  const deviationTo = (orderLineId: string, side: 'lower' | 'upper', kilos: string) => ({
    orderLineId,
    limit: { side, quantity: kilograms(kilos) },
    reason: 'The scale was read after the pour.',
  });

  it('PP2 TC1 refuses a weight above the upper limit and posts nothing', async () => {
    const { plant, orderId } = await startBatch();
    const stockBefore = await readStock(plant, CALCIUM);
    const body = await calciumBody(plant, orderId, ABOVE_THE_LIMIT);

    const refused = await plant.as('OPR-1').tryPost(productionFloorPaths.dispense, body);

    expect(refused.body).toMatchObject({ code: 'order_line_above_limit' });
    expect((await readOrder(plant, orderId)).postings).toEqual([]);
    expect(await readStock(plant, CALCIUM)).toEqual(stockBefore);
  });

  it('PP2 TC2 a production manager accepts a new limit with a reason, and the operator may not', async () => {
    const { plant, orderId } = await startBatch();
    const body = await calciumBody(plant, orderId, ABOVE_THE_LIMIT);
    const refused = await plant.as('OPR-1').tryPost(productionFloorPaths.dispense, body);
    const deviation = deviationTo(body.orderLineId, 'upper', ABOVE_THE_LIMIT);

    const byOperator = await plant
      .as('OPR-1')
      .tryPost(productionFloorPaths.acceptDeviation, deviation);
    await plant.as('MGR-1').post(productionFloorPaths.acceptDeviation, deviation);

    expect(refused.body).toMatchObject({ code: 'order_line_above_limit' });
    expect(byOperator.status).toBe(403);
    expect(await lineOf(plant, orderId, CALCIUM)).toMatchObject({
      upperLimit: kilograms(ABOVE_THE_LIMIT),
      deviations: [{ side: 'upper', reason: deviation.reason }],
    });
  });

  it('PP2 TC3 the next dispensing passes, but not by the person who accepted the limit', async () => {
    const { plant, orderId } = await startBatch();
    const body = await calciumBody(plant, orderId, ABOVE_THE_LIMIT);
    const both = await plant.signInWithRightsOf('MGR-1', 'OPR-1');
    await both.post(
      productionFloorPaths.acceptDeviation,
      deviationTo(body.orderLineId, 'upper', ABOVE_THE_LIMIT),
    );

    const bySelf = await both.tryPost(productionFloorPaths.dispense, body);
    const byAnother = await plant
      .as('OPR-1')
      .post<DispenseResult>(productionFloorPaths.dispense, body);

    expect(bySelf.body).toMatchObject({ code: 'order_deviation_accepted_by_self' });
    expect(byAnother.dispensed).toEqual(kilograms(ABOVE_THE_LIMIT));
  });

  it('PP2 TC4 a line below its lower limit is finished only once a deviation is accepted', async () => {
    const { plant, orderId } = await startBatch();
    const operator = plant.as('OPR-1');
    const body = await calciumBody(plant, orderId, BELOW_THE_LIMIT);
    await operator.post(productionFloorPaths.dispense, body);
    const { orderLineId } = body;

    const refused = await operator.tryPost(productionFloorPaths.finishLine, { orderLineId });
    await plant
      .as('MGR-1')
      .post(
        productionFloorPaths.acceptDeviation,
        deviationTo(orderLineId, 'lower', BELOW_THE_LIMIT),
      );
    await operator.post(productionFloorPaths.finishLine, { orderLineId });

    expect(refused.body).toMatchObject({ code: 'order_line_below_limit' });
    expect((await lineOf(plant, orderId, CALCIUM)).finished).not.toBeNull();
  });
});
