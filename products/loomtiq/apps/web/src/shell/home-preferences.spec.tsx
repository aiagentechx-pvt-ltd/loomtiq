import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { UserPreferences } from '@loomtiq/contracts';
import type { HomeLayout } from '@loomtiq/ui/shell';
import { useHomePreferences, usePreference } from './home-preferences';

const fake = vi.hoisted(() => ({ read: vi.fn(), update: vi.fn() }));
vi.mock('../session/preferences', () => ({ preferencesClientFor: () => fake }));

const empty = {
  startOn: null,
  home: null,
  quickAccess: null,
  pinnedModules: null,
  shellLayout: null,
  savedViews: null,
};
const layout = (id: string): HomeLayout => ({ widgets: [{ id, span: 6 }], suggestions: 'shown', dismissed: [] });
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

function setup(userKey: string | null = 't:1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useHomePreferences(userKey), { wrapper }) };
}

beforeEach(() => {
  fake.read.mockReset();
  fake.update.mockReset();
});

describe('useHomePreferences', () => {
  it('reads the saved home', async () => {
    const saved = layout('a.b');
    fake.read.mockResolvedValue({ ...empty, home: saved });
    const { result } = setup();
    expect(result.current.home).toBeUndefined();
    await waitFor(() => expect(result.current.home).toEqual(saved));
    expect(result.current.editable).toBe(true);
  });

  it('never saves after a failed read', async () => {
    fake.read.mockRejectedValue(new Error('down'));
    const { result } = setup();
    await waitFor(() => expect(result.current.editable).toBe(false));
    expect(result.current.home).toBeNull();
    await expect(result.current.save(layout('x.y'))).rejects.toThrow();
    expect(fake.update).not.toHaveBeenCalled();
  });

  it('keeps the saved home when a later refetch fails', async () => {
    const saved = layout('a.b');
    fake.read.mockResolvedValueOnce({ ...empty, home: saved });
    const { client, result } = setup();
    await waitFor(() => expect(result.current.home).toEqual(saved));
    fake.read.mockRejectedValue(new Error('down'));
    await act(async () => {
      await client.refetchQueries({ queryKey: ['auth', 'preferences'] });
    });
    await waitFor(() => expect(client.getQueryState(['auth', 'preferences', 't:1'])?.status).toBe('error'));
    expect(result.current.home).toEqual(saved);
    expect(result.current.editable).toBe(true);
  });

  it('saves optimistically', async () => {
    fake.read.mockResolvedValue(empty);
    const d = deferred<unknown>();
    fake.update.mockReturnValue(d.promise);
    const { result } = setup();
    await waitFor(() => expect(result.current.home).toBeNull());
    const next = layout('a.b');
    let saving!: Promise<void>;
    act(() => {
      saving = result.current.save(next);
    });
    await waitFor(() => expect(result.current.home).toEqual(next));
    await act(async () => {
      d.resolve({ ...empty, home: next });
      await saving;
    });
  });

  it('a read still in flight when a save starts does not put the old value back', async () => {
    fake.read.mockResolvedValueOnce(empty);
    const { client, result } = setup();
    await waitFor(() => expect(result.current.home).toBeNull());
    const stale = deferred<unknown>();
    fake.read.mockReturnValueOnce(stale.promise);
    const save = deferred<unknown>();
    fake.update.mockReturnValue(save.promise);
    void client.refetchQueries({ queryKey: ['auth', 'preferences'] });
    await waitFor(() => expect(fake.read).toHaveBeenCalledTimes(2));
    const next = layout('a.b');
    let saving!: Promise<void>;
    act(() => {
      saving = result.current.save(next);
    });
    await act(async () => {
      stale.resolve(empty);
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(result.current.home).toEqual(next);
    await act(async () => {
      save.resolve({ ...empty, home: next });
      await saving;
    });
  });

  it('hands back the optimistic object after the server answers', async () => {
    fake.read.mockResolvedValue(empty);
    const next = layout('a.b');
    // Same content, different key order, as a server may serialise it.
    fake.update.mockResolvedValue({
      ...empty,
      home: { dismissed: [], suggestions: 'shown', widgets: [{ span: 6, id: 'a.b' }] },
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.home).toBeNull());
    await act(() => result.current.save(next));
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(result.current.home).toBe(next);
    expect(JSON.stringify(result.current.home)).toBe(JSON.stringify(next));
  });

  it('applies a server value that differs from the optimistic one', async () => {
    fake.read.mockResolvedValue(empty);
    const served = layout('c.d');
    fake.update.mockResolvedValue({ ...empty, home: served });
    const { result } = setup();
    await waitFor(() => expect(result.current.home).toBeNull());
    await act(() => result.current.save(layout('a.b')));
    await waitFor(() => expect(result.current.home).toEqual(served));
  });

  it('serialises saves and keeps the newest state', async () => {
    fake.read.mockResolvedValue(empty);
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    fake.update.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = setup();
    await waitFor(() => expect(result.current.home).toBeNull());
    const one = layout('a.b');
    const two = layout('c.d');
    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = result.current.save(one);
      p2 = result.current.save(two);
    });
    await waitFor(() => expect(fake.update).toHaveBeenCalledTimes(1));
    expect(fake.update).toHaveBeenCalledWith({ home: one });
    await act(async () => {
      first.resolve({ ...empty, home: one });
      await p1;
    });
    await waitFor(() => expect(fake.update).toHaveBeenCalledTimes(2));
    expect(result.current.home).toEqual(two);
    await act(async () => {
      second.resolve({ ...empty, home: two });
      await p2;
    });
    expect(result.current.home).toEqual(two);
  });

  it('puts the confirmed value back when a save fails', async () => {
    const saved = layout('a.b');
    fake.read.mockResolvedValue({ ...empty, home: saved });
    fake.update.mockRejectedValue(new Error('no'));
    const { result } = setup();
    await waitFor(() => expect(result.current.home).toEqual(saved));
    await act(async () => {
      await expect(result.current.save(layout('c.d'))).rejects.toThrow();
    });
    expect(result.current.home).toEqual(saved);
  });

  it('keeps a pending quick access value when a home save answers first', async () => {
    fake.read.mockResolvedValue(empty);
    const homeAnswer = deferred<UserPreferences>();
    const quickAnswer = deferred<UserPreferences>();
    fake.update.mockImplementation((patch: object) =>
      'home' in patch ? homeAnswer.promise : quickAnswer.promise,
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => ({ home: useHomePreferences('t:1'), quick: usePreference('t:1', 'quickAccess') }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.quick.value).toBeNull());
    let saves!: Promise<unknown>;
    act(() => {
      saves = Promise.all([
        result.current.home.save(layout('a.b')),
        result.current.quick.save(['workforce.employee']),
      ]);
    });
    await act(async () => {
      homeAnswer.resolve({ ...empty, home: layout('a.b') });
      await homeAnswer.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const cached = () => client.getQueryData<UserPreferences>(['auth', 'preferences', 't:1']);
    expect(cached()?.home).toEqual(layout('a.b'));
    expect(cached()?.quickAccess).toEqual(['workforce.employee']);
    await act(async () => {
      quickAnswer.resolve({ ...empty, home: layout('a.b'), quickAccess: ['workforce.employee'] });
      await saves;
    });
    await waitFor(() => expect(result.current.quick.value).toEqual(['workforce.employee']));
    expect(result.current.home.home).toEqual(layout('a.b'));
  });
});
