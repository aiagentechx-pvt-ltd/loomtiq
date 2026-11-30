import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePagedLoad } from './use-paged-load';

type PagedPage = { rows: string[]; nextPageToken: string | null };

function deferred<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<Value>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const firstPage: PagedPage = { rows: ['a'], nextPageToken: '1' };
const lastPage: PagedPage = { rows: ['b'], nextPageToken: null };

describe('usePagedLoad', () => {
  it('UI-T01 TC1 appends the next page and ends with no next token', async () => {
    const fetchPage = (token: string | undefined) =>
      Promise.resolve(token === undefined ? firstPage : lastPage);
    const { result } = renderHook(() => usePagedLoad(fetchPage));
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));

    act(() => {
      result.current.loadMore();
    });
    await waitFor(() => {
      expect(result.current.state).toEqual({
        kind: 'ready',
        rows: ['a', 'b'],
        nextPageToken: null,
        isLoadingMore: false,
      });
    });
  });

  it('UI-T01 TC1 is failed when the first page fails', async () => {
    const fetchPage = () => Promise.reject(new Error('down'));
    const { result } = renderHook(() => usePagedLoad<string>(fetchPage));
    await waitFor(() => expect(result.current.state.kind).toBe('failed'));
  });

  it('UI-T01 TC1 ignores a response that arrives after the query changed', async () => {
    const slow = deferred<PagedPage>();
    const slowFetch = () => slow.promise;
    const quickFetch = () => Promise.resolve<PagedPage>({ rows: ['new'], nextPageToken: null });
    const { result, rerender } = renderHook(({ fetchPage }) => usePagedLoad(fetchPage), {
      initialProps: { fetchPage: slowFetch },
    });
    rerender({ fetchPage: quickFetch });
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));

    await act(async () => {
      slow.resolve({ rows: ['old'], nextPageToken: null });
      await slow.promise;
    });
    expect(result.current.state).toMatchObject({ kind: 'ready', rows: ['new'] });
  });
});
