import { describe, expect, it, vi } from 'vitest';
import { httpQualityApi } from './http-quality-api';
import { MemoryQualityReadApi } from './memory-quality-read-api';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http quality measures', () => {
  it('#1274 TC1 reads the measures of a period from the contract path', async () => {
    const measures = await new MemoryQualityReadApi().measures();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: measures }));

    expect(await httpQualityApi(fetchImpl).measures({ period: 'this_week' })).toEqual(measures);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/measures?period=this_week');
  });

  it('#1274 TC6 says that the measures could not be loaded when the route refuses', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({}, 403));

    await expect(httpQualityApi(fetchImpl).measures({ period: 'this_week' })).rejects.toThrow(
      'The quality measures could not be loaded.',
    );
  });
});

describe('http quality worklist summary', () => {
  it('#1826 reads the figures from the contract path', async () => {
    const summary = await new MemoryQualityReadApi().worklistSummary();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: summary }));

    expect(await httpQualityApi(fetchImpl).worklistSummary()).toEqual(summary);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/worklist-summary');
  });
});
