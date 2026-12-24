import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { draftFabricReceipt, useInspectionHost } from './inspection-host-support';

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
});
