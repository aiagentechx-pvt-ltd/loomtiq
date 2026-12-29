import { httpPreferencesClient, preferencesClientFor } from './preferences';

const home = {
  widgets: [{ id: 'a.b', span: 6 as const }],
  suggestions: 'shown' as const,
  dismissed: [],
};
const empty = {
  startOn: null,
  home: null,
  quickAccess: null,
  pinnedModules: null,
  shellLayout: null,
  savedViews: null,
};

describe('http preferences client', () => {
  const reply = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it('the http client reads and patches /auth/preferences', async () => {
    const prefs = { ...empty, home };
    const fetchFn = reply(200, { ['data']: prefs });
    const client = httpPreferencesClient(fetchFn as unknown as typeof fetch);
    expect(await client.read()).toEqual(prefs);
    expect(fetchFn).toHaveBeenCalledWith('/auth/preferences', { credentials: 'same-origin' });
    expect(await client.update({ home: null })).toEqual(prefs);
    expect(fetchFn).toHaveBeenLastCalledWith('/auth/preferences', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: '{"home":null}',
    });
  });

  it('refuses a patch the API would refuse, without sending it', async () => {
    const fetchFn = reply(200, { ['data']: empty });
    const client = httpPreferencesClient(fetchFn as unknown as typeof fetch);
    const widgets = Array.from({ length: 25 }, (_, i) => ({ id: `m.s${i}`, span: 6 as const }));
    await expect(client.update({ home: { ...home, widgets } })).rejects.toThrow();
    await expect(client.update({ colour: 'x' } as never)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('the preferences read keeps a saved view', async () => {
    const view = {
      name: 'Crew rolls',
      filters: { search: 'ITEM-100' },
      grouping: 'item_lot' as const,
    };
    const prefs = { ...empty, savedViews: [view] };
    const client = httpPreferencesClient(
      reply(200, { ['data']: prefs }) as unknown as typeof fetch,
    );
    expect(await client.read()).toEqual(prefs);
  });

  it('the app uses the http client', async () => {
    const fetchFn = reply(200, { ['data']: empty });
    vi.stubGlobal('fetch', fetchFn);
    try {
      expect(await preferencesClientFor().read()).toEqual(empty);
      expect(fetchFn).toHaveBeenCalledWith('/auth/preferences', { credentials: 'same-origin' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the http client throws on a refused call or a body that is not the contract shape', async () => {
    await expect(
      httpPreferencesClient(reply(500, {}) as unknown as typeof fetch).read(),
    ).rejects.toThrow();
    const bad = reply(200, { ['data']: { ...empty, home: { widgets: 'x' } } });
    await expect(httpPreferencesClient(bad as unknown as typeof fetch).read()).rejects.toThrow();
  });
});
