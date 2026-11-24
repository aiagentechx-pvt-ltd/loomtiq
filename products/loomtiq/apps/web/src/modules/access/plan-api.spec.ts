import { afterEach, vi } from 'vitest';
import { createHttpPlanApi } from '@loomtiq/access/ui';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch(answer: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(answer);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const plan = {
  product: 'loomtiq',
  planCode: 'GROWTH-50',
  state: 'active',
  validFrom: '2026-04-01',
  validTo: '2027-03-31',
  isDefault: false,
  features: ['core'],
  resources: [{ kind: 'named-user', limit: 50, inUse: 42 }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('plan client', () => {
  it('reads GET /access/plan and returns the plan', async () => {
    const fetchMock = stubFetch(json(200, { data: plan }));
    expect(await createHttpPlanApi().readPlan()).toEqual({ ok: true, data: plan });
    expect(fetchMock).toHaveBeenCalledWith('/access/plan', { credentials: 'same-origin' });
  });

  it('refuses a body that does not match the contract', async () => {
    stubFetch(json(200, { data: { ...plan, state: 'paused', resources: undefined } }));
    const result = await createHttpPlanApi().readPlan();
    expect(result.ok).toBe(false);
  });

  it('passes the failure code through', async () => {
    stubFetch(json(403, { code: 'AUTH-005', message: 'Missing permission.' }));
    expect(await createHttpPlanApi().readPlan()).toEqual({
      ok: false,
      failure: { code: 'AUTH-005', message: 'Missing permission.' },
    });
  });
});
