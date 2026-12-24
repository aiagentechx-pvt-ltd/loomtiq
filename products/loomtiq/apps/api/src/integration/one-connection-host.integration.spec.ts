import 'reflect-metadata';
import {
  dispatchGateOutResultSchema,
  dispatchResultSchema,
  stockPageSchema,
  type StockLine,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { demoFinishedGoods } from '../demo/seed-data';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();

/** With one connection, a command that needs a second one inside its transaction always fails. */
describe('commands on an api with one database connection', () => {
  const { step, startShift } = useInspectionHost(database, { poolMax: 1 });

  const send = (shift: InspectionShift, path: string, fields: object) =>
    step(shift, {
      method: 'POST',
      path,
      bearer: shift.owner,
      body: { commandId: uuidv7(), businessDate: shift.seeded.businessDate, ...fields },
    });

  async function finishedStock(shift: InspectionShift): Promise<StockLine[]> {
    const page = await step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?itemId=${shift.seeded.itemIds[demoFinishedGoods.itemCode]}`,
      bearer: shift.owner,
    });
    return stockPageSchema.parse(page).rows;
  }

  it('#1341 TC2 creates a dispatch of a carton and loose pieces, and gates it out', async () => {
    const shift = await startShift();
    const stock = await finishedStock(shift);
    const carton = stock.find((line) => line.handlingUnit !== null);
    const loose = stock.find((line) => line.handlingUnit === null);

    const created = await send(shift, '/v1/shipping/dispatches', {
      customerName: 'Customer A',
      customerReference: 'ORD-0001',
      vehicleRef: 'TRK-4471',
      driverName: 'Driver A',
      lines: [
        { kind: 'unit', handlingUnitId: carton?.handlingUnit?.id },
        {
          kind: 'stock',
          stockKeyId: loose?.stockKeyId,
          quantity: { value: '5', unit: loose?.onHand.unit },
        },
      ],
    });
    const { dispatchId } = dispatchResultSchema.parse(created);
    const left = await send(shift, '/v1/shipping/dispatches/gate-out', { dispatchId });

    expect(dispatchGateOutResultSchema.parse(left).shipMovementIds).toHaveLength(2);
  });
});
