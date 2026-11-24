import { readWorkingContext } from './working-context';

const data = {
  company: { id: 'company-1', code: 'NWF', name: 'Northwind Foods' },
  division: null,
  branch: { id: 'branch-a', code: 'RIV', name: 'Riverside plant' },
  financialYear: null,
  employee: { code: '104382', name: 'Priya Nair' },
  lastSignInAt: null,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('readWorkingContext', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the data of GET /auth/context on the session cookie', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ data }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(readWorkingContext()).resolves.toEqual(data);
    expect(fetchMock).toHaveBeenCalledWith('/auth/context', { credentials: 'same-origin' });
  });

  it('fails on a refused read', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'AUTH-001' }, 401)));
    await expect(readWorkingContext()).rejects.toThrow();
  });

  it('fails on a body that is not the contract shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json({ data: { ...data, employee: { code: 104382 } } })),
    );
    await expect(readWorkingContext()).rejects.toThrow();
  });
});
