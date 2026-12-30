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
});
