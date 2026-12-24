import { describe, expect, it, vi } from 'vitest';
import { integrationOperationsPaths } from '@loomtiq/contracts';
import { httpIntegrationApi, MemoryIntegrationApi } from '@loomtiq/integration/ui';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http integration api', () => {
  it('#502 TC1 reads the health of the connections from the contract path', async () => {
    const health = await new MemoryIntegrationApi({ withSampleConnections: true }).health();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: health }));

    expect(await httpIntegrationApi(fetchImpl).health()).toEqual(health);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(integrationOperationsPaths.health);
  });

  it('#502 TC1 a refused read throws, so the screen offers to try again', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ code: 'AUTH-006' }, 403));

    await expect(httpIntegrationApi(fetchImpl).health()).rejects.toThrow(
      'The connections could not be loaded.',
    );
  });
});
