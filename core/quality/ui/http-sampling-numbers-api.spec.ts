import { describe, expect, it, vi } from 'vitest';
import { httpSamplingNumbersApi } from './http-sampling-numbers-api';
import { samplingNumbersSample } from './standards-sample';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http sampling numbers api', () => {
  it('#2079 TC2 reads the numbers of one standard from their contract path', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: samplingNumbersSample }));

    expect(await httpSamplingNumbersApi(fetchImpl).read('standard_a')).toEqual(
      samplingNumbersSample,
    );
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/quality/sampling-numbers/standard_a');
  });

  it('#2079 TC8 throws when the numbers cannot be read', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({}, 500));

    await expect(httpSamplingNumbersApi(fetchImpl).read('standard_a')).rejects.toThrow();
  });

  it('#2080 TC5 saves and clears on their own paths, and gives a refusal back', async () => {
    const { current } = samplingNumbersSample;
    const failure = { code: 'WRITE-003', message: 'Changed since it was read.' };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: current }));
    fetchImpl.mockResolvedValueOnce(reply(failure, 409));
    const api = httpSamplingNumbersApi(fetchImpl);
    const commandId = '01977f3e-0000-7000-8000-000000000001';

    const saved = await api.save('standard_a', {
      commandId,
      numbers: { percentage: '15' },
      version: null,
    });
    const cleared = await api.clear('standard_a', { commandId, version: 2 });

    expect(saved).toEqual({ ok: true, result: current });
    expect(cleared).toMatchObject({ ok: false, failure });
    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      '/v1/quality/sampling-numbers/standard_a',
      '/v1/quality/sampling-numbers/standard_a/clear',
    ]);
  });
});
