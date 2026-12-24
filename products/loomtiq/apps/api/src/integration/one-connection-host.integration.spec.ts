import 'reflect-metadata';
import {
  dispatchGateOutResultSchema,
  dispatchResultSchema,
  stockPageSchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { demoFinishedGoods } from '../demo/seed-data';
import {
  draftFabricReceipt,
  useInspectionHost,
  type InspectionShift,
} from './inspection-host-support';

const database = useTestDatabase();
const MISSING_DELIVERY = 'The seed made no expected receipt.';

/** With one connection, a command that needs a second one inside its transaction always fails. */
describe('commands on an api with one database connection', () => {
  const host = useInspectionHost(database, { poolMax: 1 });

  it('#1341 TC1 saves, discards and confirms a draft goods receipt', async () => {
    const shift = await host.startShift();
    const spoiled = await draftFabricReceipt(host, shift, MISSING_DELIVERY);
    const discarded = await host.step(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${spoiled.goodsReceiptId}/discard`,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        goodsReceiptId: spoiled.goodsReceiptId,
        expectedVersion: spoiled.version,
        reason: 'Counted twice',
      },
    });
    expect(discarded).toMatchObject({ status: 'discarded' });

    const draft = await draftFabricReceipt(host, shift, MISSING_DELIVERY);
    await host.confirmReceipt(shift, shift.clerk, draft);

    const receipt = await host.step(shift, {
      method: 'GET',
      path: `/v1/purchasing/goods-receipts/${draft.goodsReceiptId}`,
      bearer: shift.owner,
    });
    expect(receipt).toMatchObject({ status: 'confirmed' });
  });

  /** A seeded carton and seeded loose pieces of the finished item. */
  async function finishedStock(shift: InspectionShift) {
    const page = await host.step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?itemId=${shift.seeded.itemIds[demoFinishedGoods.itemCode]}`,
      bearer: shift.owner,
    });
    const { rows } = stockPageSchema.parse(page);
    const carton = rows.find((line) => line.handlingUnit !== null)?.handlingUnit;
    const loose = rows.find((line) => line.handlingUnit === null);
    if (!carton || !loose) {
      throw new Error(`The seed needs a carton and loose pieces of ${demoFinishedGoods.itemCode}.`);
    }
    return { carton, loose };
  }

  it('#1341 TC2 creates a dispatch of a carton and loose pieces, and gates it out', async () => {
    const shift = await host.startShift();
    const { carton, loose } = await finishedStock(shift);
    const send = (path: string, fields: object) =>
      host.step(shift, {
        method: 'POST',
        path,
        bearer: shift.owner,
        body: { commandId: uuidv7(), businessDate: shift.seeded.businessDate, ...fields },
      });

    const created = await send('/v1/shipping/dispatches', {
      customerName: 'Customer A',
      customerReference: 'ORD-0001',
      vehicleRef: 'TRK-4471',
      driverName: 'Driver A',
      lines: [
        { kind: 'unit', handlingUnitId: carton.id },
        {
          kind: 'stock',
          stockKeyId: loose.stockKeyId,
          quantity: { value: '5', unit: loose.onHand.unit },
        },
      ],
    });
    const { dispatchId } = dispatchResultSchema.parse(created);
    const left = await send('/v1/shipping/dispatches/gate-out', { dispatchId });

    expect(dispatchGateOutResultSchema.parse(left).shipMovementIds).toHaveLength(2);
  });
});
