import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { receiptLinesFor } from './host-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const FABRIC_CODE = 'FAB-WOV-01';

interface RequestRead {
  requestId: string;
  version: number;
  item: { code: string };
  receiptResult: { verdict: string; reasonCode: string | null } | null;
}

describe('QUA-RCV1 receipt result through the host', () => {
  const host = useInspectionHost(database);

  async function confirmedFabricReceipt(shift: InspectionShift): Promise<string> {
    const expectedId = shift.seeded.expectedReceiptIds[0];
    if (!expectedId) {
      throw new Error('QUA-RCV1 needs a seeded expected receipt');
    }
    const expected = await host.step<{
      supplier: { id: string };
      lines: Parameters<typeof receiptLinesFor>[0];
    }>(shift, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${expectedId}`,
      bearer: shift.clerk,
    });
    const draft = await host.saveDraftReceipt(shift, {
      bearer: shift.clerk,
      supplierId: expected.supplier.id,
      expectedReceiptId: expectedId,
      lines: receiptLinesFor(expected.lines, FABRIC_CODE, (code) => locationIdOf(shift, code)),
    });
    await host.confirmReceipt(shift, shift.clerk, draft);
    return draft.goodsReceiptId;
  }

  async function fabricRequestRead(shift: InspectionShift): Promise<RequestRead> {
    const page = await host.step<{ rows: RequestRead[] }>(shift, {
      method: 'GET',
      path: '/v1/quality/worklist',
      bearer: shift.inspector,
    });
    const listed = page.rows.find((row) => row.item.code === FABRIC_CODE);
    if (!listed) {
      throw new Error('QUA-RCV1 expected an inspection request for the fabric');
    }
    return host.step<RequestRead>(shift, {
      method: 'GET',
      path: `/v1/quality/requests/${listed.requestId}`,
      bearer: shift.inspector,
    });
  }

  it('QUA-RCV1 records a failed receipt on POST /quality/receipt-results and refuses the release', async () => {
    const shift = await host.startShift();
    const goodsReceiptId = await confirmedFabricReceipt(shift);
    const held = await fabricRequestRead(shift);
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
    expect((await fabricRequestRead(shift)).receiptResult).toMatchObject({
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
