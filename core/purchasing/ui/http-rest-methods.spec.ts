import { describe, expect, it, vi } from 'vitest';
import type { CloseExpectedReceiptRestInput } from '@loomtiq/contracts';
import { httpPurchasingApi } from './http-purchasing-api';
import { receivingSampleIds } from './purchasing-receiving-sample';

const { expectedReceipt: expectedReceiptId, purchaseOrderLine: lineId } = receivingSampleIds;

const command: CloseExpectedReceiptRestInput = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000091',
  expectedReceiptId,
  expectedVersion: 2,
  lines: [
    {
      expectedReceiptLineId: lineId,
      quantity: { value: '4', unit: 'PCS' },
      decision: 'claim',
      reasonCode: 'supplier_will_not_deliver',
      note: null,
    },
  ],
};

function answering(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

describe('closing a rest over HTTP', () => {
  it('#2112 TC1 posts the closing to its route and reads the result', async () => {
    const result = {
      commandId: command.commandId,
      expectedReceiptId,
      version: 3,
      status: 'received',
    };
    const fetchImpl = answering({ ['data']: result });

    expect(await httpPurchasingApi(fetchImpl).closeExpectedReceiptRest(command)).toEqual({
      ok: true,
      result,
    });
    const [path, init] = fetchImpl.mock.calls[0] ?? [];
    expect(path).toBe(`/v1/purchasing/expected-receipts/${expectedReceiptId}/close-rest`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(command);
  });

  it('#2112 TC2 gives back a refusal with its code and message', async () => {
    const refusal = { code: 'approval_required', message: 'Approval is needed.' };

    const refused = await httpPurchasingApi(answering(refusal, 422)).closeExpectedReceiptRest(
      command,
    );

    expect(refused).toMatchObject({ ok: false, failure: refusal });
  });

  it('#2112 TC7 reads the reasons with their labels', async () => {
    const reasons = {
      rows: [{ code: 'no_longer_needed', label: 'No longer needed' }],
    };
    const fetchImpl = answering({ ['data']: reasons });

    expect(await httpPurchasingApi(fetchImpl).restClosureReasons()).toEqual(reasons);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/purchasing/rest-closure-reasons');
  });

  it('#2112 TC7 rejects when the reasons cannot be read', async () => {
    await expect(httpPurchasingApi(answering({}, 500)).restClosureReasons()).rejects.toThrow(
      'could not be loaded',
    );
  });
});
