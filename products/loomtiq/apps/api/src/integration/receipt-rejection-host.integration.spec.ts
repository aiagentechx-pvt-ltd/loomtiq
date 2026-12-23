import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  confirmedFabricReceipt,
  fabricRequestRead,
  useInspectionHost,
} from './inspection-host-support';

const database = useTestDatabase();

describe('QUA-RCV2 receipt rejection through the host', () => {
  const host = useInspectionHost(database);

  it('QUA-RCV2 rejects a whole receipt on POST /quality/receipt-rejections', async () => {
    const shift = await host.startShift();
    const goodsReceiptId = await confirmedFabricReceipt(
      host,
      shift,
      'QUA-RCV2 needs a seeded expected receipt',
    );
    const held = await fabricRequestRead(
      host,
      shift,
      'QUA-RCV2 expected an inspection request for the fabric',
    );
    const rejected = await host.step<{
      rejected: { requestId: string; movementId: string | null }[];
      skipped: unknown[];
    }>(shift, {
      method: 'POST',
      path: '/v1/quality/receipt-rejections',
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        receipt: { module: 'purchasing', type: 'goods_receipt', id: goodsReceiptId },
        reasonCode: 'quality_reject',
      },
    });
    expect(rejected.rejected.map((row) => row.requestId)).toContain(held.requestId);
    expect(rejected.skipped).toEqual([]);
    expect(
      (
        await fabricRequestRead(
          host,
          shift,
          'QUA-RCV2 expected an inspection request for the fabric',
        )
      ).state,
    ).toBe('decided');
  });
});
