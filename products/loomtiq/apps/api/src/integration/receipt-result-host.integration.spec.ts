import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  confirmedFabricReceipt,
  fabricRequestRead,
  useInspectionHost,
} from './inspection-host-support';

const database = useTestDatabase();

describe('QUA-RCV1 receipt result through the host', () => {
  const host = useInspectionHost(database);

  it('QUA-RCV1 records a failed receipt on POST /quality/receipt-results and refuses the release', async () => {
    const shift = await host.startShift();
    const goodsReceiptId = await confirmedFabricReceipt(
      host,
      shift,
      'QUA-RCV1 needs a seeded expected receipt',
    );
    const held = await fabricRequestRead(
      host,
      shift,
      'QUA-RCV1 expected an inspection request for the fabric',
    );
    const recorded = await host.step<{ receiptResultId: string; verdict: string }>(shift, {
      method: 'POST',
      path: '/v1/quality/receipt-results',
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        receipt: { module: 'purchasing', type: 'goods_receipt', id: goodsReceiptId },
        verdict: 'fail',
        reasonCode: 'quality_fail',
      },
    });
    expect(recorded.verdict).toBe('fail');
    expect(
      (
        await fabricRequestRead(
          host,
          shift,
          'QUA-RCV1 expected an inspection request for the fabric',
        )
      ).receiptResult,
    ).toMatchObject({
      verdict: 'fail',
      reasonCode: 'quality_fail',
    });
    const refused = await host.attempt(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${held.requestId}/disposition`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        requestId: held.requestId,
        expectedRequestVersion: held.version,
        action: 'release',
        reason: null,
      },
    });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.body.code).toBe('receipt_result_failed');
  });
});
