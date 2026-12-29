import { describe, expect, it, vi } from 'vitest';
import { httpStandardLimitsReads } from './standard-limits-reads';
import { standardLimitsSample } from './standards-sample';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http standard limits reads', () => {
  it('#1822 TC2 reads the standards that have limits, and the limits of one, from their contract paths', async () => {
    const { standardCode, label, packLimits } = standardLimitsSample;
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: [{ standardCode, label, packLimits }] }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: standardLimitsSample }));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const limitsReads = httpStandardLimitsReads(fetchImpl);

    expect(await limitsReads.standards()).toEqual([{ standardCode, label, packLimits }]);
    expect(await limitsReads.read(standardCode)).toEqual(standardLimitsSample);
    await expect(limitsReads.standards()).rejects.toThrow();
    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      '/v1/quality/standard-limits',
      '/v1/quality/standard-limits/standard_a',
      '/v1/quality/standard-limits',
    ]);
  });
});
