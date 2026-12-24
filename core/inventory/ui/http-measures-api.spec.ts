import { describe, expect, it, vi } from 'vitest';
import { inventoryMeasurePaths } from '@loomtiq/contracts';
import { httpInventoryMeasuresApi } from './http-measures-api';
import { MemoryInventoryMeasuresApi } from './memory-measures-api';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http inventory measures api', () => {
  it('#1277 TC1 reads the stock measures from the contract path', async () => {
    const measures = await new MemoryInventoryMeasuresApi().stockMeasures();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: measures }));

    expect(await httpInventoryMeasuresApi(fetchImpl).stockMeasures()).toEqual(measures);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(inventoryMeasurePaths.stockMeasures);
  });

  it('#1277 TC5 says that the measures could not be loaded when the route refuses', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({}, 403));

    await expect(httpInventoryMeasuresApi(fetchImpl).stockMeasures()).rejects.toThrow(
      'The stock measures could not be loaded.',
    );
  });

  it('#1278 TC1 reads the count measures of a period from the contract path', async () => {
    const measures = await new MemoryInventoryMeasuresApi().countMeasures();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: measures }));

    expect(
      await httpInventoryMeasuresApi(fetchImpl).countMeasures({ period: 'this_week' }),
    ).toEqual(measures);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${inventoryMeasurePaths.countMeasures}?period=this_week`,
    );
  });

  it('#1278 TC5 says that the count measures could not be loaded when the route refuses', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({}, 403));

    await expect(
      httpInventoryMeasuresApi(fetchImpl).countMeasures({ period: 'this_week' }),
    ).rejects.toThrow('The count measures could not be loaded.');
  });
});
