import { describe, expect, it, vi } from 'vitest';
import { inventoryMeasurePaths } from '@loomtiq/contracts';
import { httpInventoryMeasuresApi } from './http-measures-api';
import { IdleDaysRefusedError } from './measures-api';
import { MemoryInventoryMeasuresApi } from './memory-measures-api';
import { stockHealthSample } from './stock-health-sample';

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

  const healthReads = [
    { read: 'stockAge', path: '/v1/inventory/stock-age' },
    { read: 'zoneFill', path: '/v1/inventory/zone-fill' },
    { read: 'countAccuracy', path: '/v1/inventory/count-accuracy' },
  ] as const;

  it.each(healthReads)('#1786 TC1 reads $read from the contract path', async ({ read, path }) => {
    const answer = stockHealthSample[read];
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: answer }));

    expect(await httpInventoryMeasuresApi(fetchImpl)[read]()).toEqual(answer);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(path);
  });

  it('#1786 TC2 asks for the idle stock of the days chosen', async () => {
    const { idleStock } = stockHealthSample;
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: idleStock }));

    expect(await httpInventoryMeasuresApi(fetchImpl).idleStock({ days: 90 })).toEqual(idleStock);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/inventory/idle-stock?days=90');
  });

  it('#1786 TC2 tells days that the pack does not offer from a read that failed', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const api = httpInventoryMeasuresApi(fetchImpl);

    fetchImpl.mockResolvedValueOnce(reply({}, 400));
    await expect(api.idleStock({ days: 7 })).rejects.toThrow(IdleDaysRefusedError);
    fetchImpl.mockResolvedValueOnce(reply({}, 503));
    await expect(api.idleStock({ days: 180 })).rejects.toThrow(
      'The idle stock could not be loaded.',
    );
  });

  it('#1786 says that the stock ages could not be loaded when the route refuses', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({}, 403));

    await expect(httpInventoryMeasuresApi(fetchImpl).stockAge()).rejects.toThrow(
      'The stock ages could not be loaded.',
    );
  });
});
