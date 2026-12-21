import 'reflect-metadata';
import { receivedUnitErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { THREAD_CODE, announceThreadCartons } from './carton-announcement-support';
import { receiptLinesFor } from './host-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const CARTON_PIECES = '10';
const PALLET = { code: 'PAL-1', typeKey: 'pallet' };

describe('#966 a scan of an item not kept in handling units through the host', () => {
  const { attempt, step, startShift, saveDraftReceipt } = useInspectionHost(database);

  /**
   * The demo thread has no tracking policy. Its seeded announcement has no cartons, so it is
   * voided and announced again with one, and a draft receipt is opened over it.
   */
  async function draftOfOneCarton(shift: InspectionShift) {
    const detail = await announceThreadCartons(step, shift, {
      cartonCount: 1,
      cartonPieces: CARTON_PIECES,
      linePieces: CARTON_PIECES,
      keptInUnits: false,
    });
    const draft = await saveDraftReceipt(shift, {
      bearer: shift.owner,
      supplierId: detail.supplier.id,
      expectedReceiptId: detail.expectedReceiptId,
      lines: receiptLinesFor(detail.lines, THREAD_CODE, () => locationIdOf(shift, 'RCV-01')),
    });
    const [unit] = detail.lines.flatMap((line) => line.units);
    if (!unit) {
      throw new Error('#966 expected the announced carton');
    }
    return { goodsReceiptId: draft.goodsReceiptId, packageId: unit.unitId };
  }

  it('#966 TC3 refuses the first scan of the demo thread, names the item, and the pallet is never opened', async () => {
    const shift = await startShift();
    const { goodsReceiptId, packageId } = await draftOfOneCarton(shift);

    const answer = await attempt(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/received-units`,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId,
        packageId,
        attributes: [],
        pallet: PALLET,
      },
    });

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(receivedUnitErrors.itemNotKeptInUnits.code);
    expect(answer.body.fields?.[0]?.message).toContain(THREAD_CODE);
    const units = await step<{ units: unknown[]; pallets: unknown[] }>(shift, {
      method: 'GET',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/received-units`,
      bearer: shift.owner,
    });
    expect(units).toMatchObject({ units: [], pallets: [] });
  });
});
