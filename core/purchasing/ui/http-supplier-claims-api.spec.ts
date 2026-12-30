import { describe, expect, it, vi } from 'vitest';
import { settledWithoutGoods, supplierClaimErrors } from '@loomtiq/contracts';
import { httpSupplierClaimsApi } from './http-supplier-claims-api';

const claimId = '0199b2a0-7c31-7abc-8def-0000000001c1';
const supplierId = '0199b2a0-7c31-7abc-8def-0000000001c2';
const commandId = '0199b2a0-7c31-7abc-8def-0000000001c3';

function apiAnswering(body: unknown, status = 200) {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { api: httpSupplierClaimsApi(fetchImpl), fetchImpl };
}

describe('http supplier claims api', () => {
  it('#2416 TC2 sends the state, the supplier and the page token to the server', async () => {
    const { api, fetchImpl } = apiAnswering({ ['data']: { rows: [], nextPageToken: null } });

    await api.claims({
      statuses: ['open', 'partly_settled'],
      supplierId,
      pageSize: 50,
      pageToken: 'next-token',
    });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/purchasing/supplier-claims?pageSize=50&statuses=open%2Cpartly_settled&supplierId=${supplierId}&pageToken=next-token`,
    );
  });

  it('#2416 TC4 posts a settlement to the claim and hands back the new state', async () => {
    const result = {
      commandId,
      claimId,
      version: 2,
      status: 'settled',
      openQuantity: { value: '0', unit: 'H87' },
    };
    const { api, fetchImpl } = apiAnswering({ ['data']: result });

    const answer = await api.settleClaim({
      commandId,
      claimId,
      expectedVersion: 1,
      quantity: { value: '4', unit: 'H87' },
      settlement: { kind: settledWithoutGoods, reason: 'Credit note received' },
    });

    expect(answer).toEqual({ ok: true, result });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`/v1/purchasing/supplier-claims/${claimId}/settle`);
  });

  it('#2416 TC7 hands back a refusal with the server words', async () => {
    const { api } = apiAnswering(supplierClaimErrors.claimNotOpen, 422);

    const answer = await api.withdrawClaim({
      commandId,
      claimId,
      expectedVersion: 1,
      reason: 'Claimed by mistake',
    });

    expect(answer).toMatchObject({ ok: false, failure: supplierClaimErrors.claimNotOpen });
  });
});
