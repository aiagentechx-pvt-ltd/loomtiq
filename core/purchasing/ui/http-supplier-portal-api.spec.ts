import { describe, expect, it, vi } from 'vitest';
import {
  supplierPortalErrors,
  supplierPortalHomeSchema,
  supplierPortalPaths,
} from '@loomtiq/contracts';
import { sampleGatePassResult, sampleGatePassSheet } from './gate-pass-sample';
import { httpSupplierPortalApi } from './http-supplier-portal-api';
import { MemorySupplierPortalApi } from './memory-supplier-portal-api';
import { packingListSampleFiles } from './packing-list-sample';
import { SupplierPortalRateLimitedError } from './supplier-portal-api';
import {
  sampleSupplierPortalHome,
  sampleSupplierPortalOrder,
  supplierPortalSampleIds,
} from './supplier-portal-sample';

const commandId = '0199b2a0-7c31-7abc-8def-000000000091';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const packingListRequest = {
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'csv' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: { fields: {}, attributes: {} },
  replaces: null,
};

function expectMultipart(body: unknown, request: unknown, file: File): void {
  if (!(body instanceof FormData)) {
    throw new Error('The body is not multipart.');
  }
  expect(body.get('payload')).toBe(JSON.stringify(request));
  expect(body.get('file')).toBe(file);
}

describe('http supplier portal api', () => {
  it('SUP-W01 TC3 reads the home from the C01 path and parses it with the C01 schema', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: sampleSupplierPortalHome() }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { supplier: 'x' } }));

    const api = httpSupplierPortalApi(fetchImpl);

    await expect(api.home()).resolves.toEqual(
      supplierPortalHomeSchema.parse(sampleSupplierPortalHome()),
    );
    await expect(api.home()).rejects.toThrow();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(supplierPortalPaths.home);
  });

  it('SUP-W01 TC3 rejects a 429 read with the rate_limited message', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(supplierPortalErrors.rateLimited, 429));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));

    const api = httpSupplierPortalApi(fetchImpl);

    await expect(api.home()).rejects.toThrow(SupplierPortalRateLimitedError);
    await expect(api.home()).rejects.toThrow(/^The supplier home could not be loaded\.$/);
  });

  it('SUP-W01 TC3 sends packing lists as multipart and downloads the template as bytes', async () => {
    const memory = new MemorySupplierPortalApi();
    const clean = new File(['a,b'], packingListSampleFiles.clean, { type: 'text/csv' });
    const request = packingListRequest;
    const previewed = await memory.previewPackingList({ request, file: clean });
    const committed = await memory.commitPackingList({
      request: { ...request, commandId },
      file: clean,
    });
    if (!previewed.ok || !committed.ok)
      throw new Error('The memory client refused the sample file.');
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response(new Uint8Array([80, 76]), { status: 200 }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: previewed.preview }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: committed.result }));

    const api = httpSupplierPortalApi(fetchImpl);
    const template = await api.packingListTemplate();
    const preview = await api.previewPackingList({ request, file: clean });
    const commit = await api.commitPackingList({ request: { ...request, commandId }, file: clean });

    expect(template.ok && new Uint8Array(template.bytes)).toEqual(new Uint8Array([80, 76]));
    expect(preview.ok && commit.ok).toBe(true);
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      supplierPortalPaths.packingListTemplate,
      supplierPortalPaths.packingListPreview,
      supplierPortalPaths.packingListCommit,
    ]);
    const commitBody = { request: { ...request, commandId }, file: clean };
    expectMultipart(fetchImpl.mock.calls[1]?.[1]?.body, request, clean);
    expectMultipart(fetchImpl.mock.calls[2]?.[1]?.body, commitBody.request, clean);
  });

  it('SUP-W01 TC3 answers a 429 on commit with ok false and rate_limited', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(supplierPortalErrors.rateLimited, 429));
    const clean = new File(['a,b'], packingListSampleFiles.clean, { type: 'text/csv' });

    const commit = await httpSupplierPortalApi(fetchImpl).commitPackingList({
      request: { ...packingListRequest, commandId },
      file: clean,
    });

    expect(commit).toMatchObject({
      ok: false,
      failure: { code: supplierPortalErrors.rateLimited.code },
    });
  });

  it('PUR-T10g TC4 does not call a gateway timeout a refused import', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response('<html></html>', { status: 504 }));

    await expect(
      httpSupplierPortalApi(fetchImpl).commitPackingList({
        request: { ...packingListRequest, commandId },
        file: new File(['a,b'], packingListSampleFiles.clean),
      }),
    ).rejects.toThrow('504');
  });

  it('#1816 TC3 reads one order, and answers null for one that is not found', async () => {
    const order = sampleSupplierPortalOrder();
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: order }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));
    fetchImpl.mockResolvedValueOnce(reply(supplierPortalErrors.rateLimited, 429));
    const api = httpSupplierPortalApi(fetchImpl);

    await expect(api.order(order.purchaseOrder.id)).resolves.toEqual(order);
    await expect(api.order('missing')).resolves.toBeNull();
    await expect(api.order(order.purchaseOrder.id)).rejects.toBeInstanceOf(
      SupplierPortalRateLimitedError,
    );
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/purchasing/supplier-portal/purchase-orders/${order.purchaseOrder.id}`,
    );
  });

  it('SUP-W01 TC3 reads and issues the gate pass on the C01 paths', async () => {
    const { shipmentWithoutPass } = supplierPortalSampleIds;
    const sheet = sampleGatePassSheet(shipmentWithoutPass);
    const issued = sampleGatePassResult(commandId);
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: sheet }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: issued }));
    const command = {
      commandId,
      businessDate: '2026-12-10',
      expectedReceiptId: shipmentWithoutPass,
      vehicleRef: 'VEH-0001',
      driverName: 'Driver One',
      sealRef: null,
    };

    const api = httpSupplierPortalApi(fetchImpl);

    await expect(api.gatePassSheet(shipmentWithoutPass)).resolves.toEqual(sheet);
    expect(await api.gatePassSheet('missing')).toBeNull();
    await expect(api.issueGatePass(command)).resolves.toEqual({ ok: true, result: issued });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      supplierPortalPaths.gatePassSheet.replace('{expectedReceiptId}', shipmentWithoutPass),
    );
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(supplierPortalPaths.gatePassIssue);
    expect(fetchImpl.mock.calls[2]?.[1]?.body).toBe(JSON.stringify(command));
  });
});
