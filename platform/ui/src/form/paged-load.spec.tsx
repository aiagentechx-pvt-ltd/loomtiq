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
const bothPagesLoaded = {
  kind: 'ready',
  rows: ['a', 'b'],
  nextPageToken: null,
  isLoadingMore: false,
  hasLoadMoreFailed: false,
};

type FetchPage = (token: string | undefined) => Promise<PagedPage>;

/** Renders the hook and waits until its first page is shown. */
async function renderFirstPage(fetchPage: FetchPage) {
  const { result } = renderHook(() => usePagedLoad(fetchPage));
  await waitFor(() => expect(result.current.state.kind).toBe('ready'));
  return result;
}

/** Asks for the next page and waits until the state is the expected one. */
async function loadMoreUntil(
  result: Awaited<ReturnType<typeof renderFirstPage>>,
  expected: Record<string, unknown>,
) {
  act(() => {
    result.current.loadMore();
  });
  await waitFor(() => expect(result.current.state).toEqual(expected));
}

describe('usePagedLoad', () => {
  it('UI-T01 TC1 appends the next page and ends with no next token', async () => {
    const result = await renderFirstPage((token) =>
      Promise.resolve(token === undefined ? firstPage : lastPage),
    );
    await loadMoreUntil(result, bothPagesLoaded);
  });

  it('UI-T01 TC1 is failed when the first page fails', async () => {
    const fetchPage = () => Promise.reject(new Error('down'));
    const { result } = renderHook(() => usePagedLoad<string>(fetchPage));
    await waitFor(() => expect(result.current.state.kind).toBe('failed'));
  });

  it('#703 TC1 keeps the loaded rows when Load more fails, and Retry loads the next page', async () => {
    let isSecondPageDown = true;
    const result = await renderFirstPage((token) => {
      if (token === undefined) {
        return Promise.resolve(firstPage);
      }
      return isSecondPageDown ? Promise.reject(new Error('down')) : Promise.resolve(lastPage);
    });
    await loadMoreUntil(result, {
      kind: 'ready',
      rows: ['a'],
      nextPageToken: '1',
      isLoadingMore: false,
      hasLoadMoreFailed: true,
    });

    isSecondPageDown = false;
    await loadMoreUntil(result, bothPagesLoaded);
  });

  it('#703 TC2 drops a next page that fails after the list was reloaded', async () => {
    const pendingNextPage = deferred<PagedPage>();
    let firstPageRows = ['a'];
    const result = await renderFirstPage((token) =>
      token === undefined
        ? Promise.resolve<PagedPage>({ rows: firstPageRows, nextPageToken: '1' })
        : pendingNextPage.promise,
    );

    act(() => {
      result.current.loadMore();
    });
    firstPageRows = ['fresh'];
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.state).toMatchObject({ rows: ['fresh'] }));

    await act(async () => {
      pendingNextPage.reject(new Error('down'));
      await pendingNextPage.promise.catch(() => undefined);
    });
    expect(result.current.state).toEqual({
      kind: 'ready',
      rows: ['fresh'],
      nextPageToken: '1',
      isLoadingMore: false,
      hasLoadMoreFailed: false,
    });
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
