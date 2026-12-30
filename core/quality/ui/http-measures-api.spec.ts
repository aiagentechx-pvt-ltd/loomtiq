import { describe, expect, it, vi } from 'vitest';
import { httpSupplierQualityApi } from './http-measures-api';
import { qualityTrendSample, supplierQualitySample } from './supplier-quality-sample';

const SUPPLIER_ID = '0199b2a0-7c31-7abc-8def-060000000001';

const answering = (answer: unknown, status = 200) =>
  vi.fn<typeof fetch>(() =>
    Promise.resolve(new Response(JSON.stringify({ ['data']: answer }), { status })),
  );

describe('supplier quality client', () => {
  it('#1803 asks for the suppliers of the months chosen', async () => {
    const fetchImpl = answering(supplierQualitySample);

    await expect(httpSupplierQualityApi(fetchImpl).supplierQuality({ months: 6 })).resolves.toEqual(
      supplierQualitySample,
    );
    expect(fetchImpl.mock.lastCall?.[0]).toBe('/v1/quality/supplier-quality?months=6');
  });

  it('#1803 asks for the weeks of one supplier, or of all without one', async () => {
    const fetchImpl = answering(qualityTrendSample);
    const api = httpSupplierQualityApi(fetchImpl);

    await expect(api.qualityTrend({ months: 3, supplierId: SUPPLIER_ID })).resolves.toEqual(
      qualityTrendSample,
    );
    expect(fetchImpl.mock.lastCall?.[0]).toBe(
      `/v1/quality/quality-trend?months=3&supplierId=${SUPPLIER_ID}`,
    );
    fetchImpl.mockClear();
    fetchImpl.mockImplementation(answering(qualityTrendSample));
    await api.qualityTrend({ months: 3, supplierId: undefined });
    expect(fetchImpl.mock.lastCall?.[0]).toBe('/v1/quality/quality-trend?months=3');
  });

  it('#1803 a refused read fails', async () => {
    const api = httpSupplierQualityApi(answering(null, 403));

    await expect(api.supplierQuality({ months: 3 })).rejects.toThrow('could not be loaded');
    await expect(api.qualityTrend({ months: 3 })).rejects.toThrow('could not be loaded');
  });
});
