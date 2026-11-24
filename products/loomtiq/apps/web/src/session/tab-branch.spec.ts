import {
  BRANCH_HEADER,
  clearTabBranch,
  readTabBranch,
  withTabBranch,
  writeTabBranch,
} from './tab-branch';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

function sentBranch(call: unknown[] | undefined): string | null {
  const [input, init] = (call ?? []) as [RequestInfo | URL, RequestInit | undefined];
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  return headers.get(BRANCH_HEADER);
}

describe('the tab branch', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('is held in this tab only, and can be dropped', () => {
    expect(readTabBranch()).toBeNull();
    writeTabBranch('branch-a');
    expect(readTabBranch()).toBe('branch-a');
    expect(localStorage.getItem('loomtiq.tab.branch')).toBeNull();
    clearTabBranch();
    expect(readTabBranch()).toBeNull();
  });

  it('two tabs on different branches each send their own header', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }));
    const first = memoryStorage();
    const second = memoryStorage();
    writeTabBranch('branch-a', first);
    writeTabBranch('branch-b', second);
    await withTabBranch(base, first)('/auth/menu');
    await withTabBranch(base, second)('/master-data/organisation/branches?page=1');
    expect(sentBranch(base.mock.calls[0])).toBe('branch-a');
    expect(sentBranch(base.mock.calls[1])).toBe('branch-b');
  });

  it('sends no header before the tab has a branch', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }));
    await withTabBranch(base, memoryStorage())('/auth/menu');
    expect(sentBranch(base.mock.calls[0])).toBeNull();
  });

  it('keeps the other headers and a header the caller set itself', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }));
    const storage = memoryStorage();
    writeTabBranch('branch-a', storage);
    const send = withTabBranch(base, storage);
    await send('/auth/menu', { headers: { [BRANCH_HEADER]: 'branch-b' } });
    await send('/access/policy', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
    });
    expect(sentBranch(base.mock.calls[0])).toBe('branch-b');
    expect(sentBranch(base.mock.calls[1])).toBe('branch-a');
    const [, init] = base.mock.calls[1] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(init.method).toBe('PUT');
  });

  it('adds the header to a Request on this origin', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }));
    const storage = memoryStorage();
    writeTabBranch('branch-a', storage);
    await withTabBranch(base, storage)(new Request(`${location.origin}/auth/branches`));
    expect(sentBranch(base.mock.calls[0])).toBe('branch-a');
  });

  it('never sends the branch to another origin, such as a storage upload url', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }));
    const storage = memoryStorage();
    writeTabBranch('branch-a', storage);
    const send = withTabBranch(base, storage);
    await send('https://uploads.example.com/bucket/file?signature=x', { method: 'PUT' });
    await send(new URL('https://uploads.example.com/other'));
    expect(sentBranch(base.mock.calls[0])).toBeNull();
    expect(sentBranch(base.mock.calls[1])).toBeNull();
  });
});

describe('installing the tab branch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('wraps the global fetch, so every request the app makes carries the branch', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', base);
    sessionStorage.setItem('loomtiq.tab.branch', 'branch-a');
    await import('./install-tab-branch');
    expect(globalThis.fetch).not.toBe(base);
    await fetch('/workforce/employees');
    expect(sentBranch(base.mock.calls[0])).toBe('branch-a');
    sessionStorage.clear();
  });
});
