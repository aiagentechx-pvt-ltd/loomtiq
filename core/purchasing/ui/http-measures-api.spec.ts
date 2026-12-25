import { describe, expect, it, vi } from 'vitest';
import type { ReceivingMeasures } from '@loomtiq/contracts';
import { httpPurchasingMeasuresApi } from './http-measures-api';

const nothing = { medianMinutes: null, receiptCount: 0, waitingCount: 0 };
const measures: ReceivingMeasures = {
  dockToStock: {
    current: { medianMinutes: 150, receiptCount: 4, waitingCount: 1 },
    previous: nothing,
  },
  confirmedSameDay: {
    current: { sameDay: 3, confirmed: 5 },
    previous: { sameDay: 0, confirmed: 0 },
  },
  weeks: Array.from({ length: 12 }, () => ({
    weekStartsOn: '2026-12-21',
    medianMinutes: null,
    receiptCount: 0,
  })),
};

describe('http purchasing measures api', () => {
  it('#1275 reads the receiving measures of the period asked for', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify({ ['data']: measures })));

    expect(await httpPurchasingMeasuresApi(fetchImpl).receivingMeasures('this_week')).toEqual(
      measures,
    );
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/purchasing/receiving-measures?period=this_week');
  });

  it('#1275 rejects a refused read, naming the period', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response('{}', { status: 403 }));

    await expect(
      httpPurchasingMeasuresApi(fetchImpl).receivingMeasures('quarter_to_date'),
    ).rejects.toThrow('quarter_to_date');
  });

  it('#1276 reads the arrival packages', async () => {
    const packages = { expectedNextSevenDays: 10, atGateOrUnloading: 20, receiptOpen: 30 };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify({ ['data']: packages })));

    expect(await httpPurchasingMeasuresApi(fetchImpl).arrivalPackages()).toEqual(packages);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/purchasing/arrival-packages');
  });

  it('#1276 rejects a refused read of the arrival packages', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response('{}', { status: 403 }));

    await expect(httpPurchasingMeasuresApi(fetchImpl).arrivalPackages()).rejects.toThrow(
      'could not be loaded',
    );
  });
});
