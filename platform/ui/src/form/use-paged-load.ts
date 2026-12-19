import { useEffect, useRef, useState } from 'react';

interface Page<Row> {
  rows: readonly Row[];
  nextPageToken: string | null;
}

export type PagedState<Row> =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      rows: readonly Row[];
      nextPageToken: string | null;
      isLoadingMore: boolean;
      hasLoadMoreFailed: boolean;
    };

/**
 * Loads the first page whenever `fetchPage` changes, and appends the next page on `loadMore`.
 * A failed next page keeps the loaded rows and the page token (`hasLoadMoreFailed`); calling
 * `loadMore` again retries it.
 * `fetchPage` must keep its identity until the query changes (wrap it in `useCallback`).
 */
export function usePagedLoad<Row>(
  fetchPage: (pageToken: string | undefined) => Promise<Page<Row>>,
) {
  const [state, setState] = useState<PagedState<Row>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  /** Bumped by every first-page load, so a next page asked for before it is dropped. */
  const firstPageLoads = useRef(0);

  useEffect(() => {
    let isStale = false;
    firstPageLoads.current += 1;
    setState({ kind: 'loading' });
    fetchPage(undefined).then(
      (page) => {
        if (!isStale) {
          setState({ kind: 'ready', ...page, isLoadingMore: false, hasLoadMoreFailed: false });
        }
      },
      () => {
        if (!isStale) {
          setState({ kind: 'failed' });
        }
      },
    );
    return () => {
      isStale = true;
    };
  }, [fetchPage, attempt]);

  function loadMore() {
    if (state.kind !== 'ready' || state.nextPageToken === null || state.isLoadingMore) {
      return;
    }
    const { rows, nextPageToken } = state;
    const loadsWhenAsked = firstPageLoads.current;
    setState({ ...state, isLoadingMore: true, hasLoadMoreFailed: false });
    fetchPage(nextPageToken).then(
      (page) => {
        if (firstPageLoads.current === loadsWhenAsked) {
          setState({
            kind: 'ready',
            rows: [...rows, ...page.rows],
            nextPageToken: page.nextPageToken,
            isLoadingMore: false,
            hasLoadMoreFailed: false,
          });
        }
      },
      () => {
        if (firstPageLoads.current === loadsWhenAsked) {
          setState({ ...state, hasLoadMoreFailed: true });
        }
      },
    );
  }

  return {
    state,
    loadMore,
    retry: () => {
      setAttempt((count) => count + 1);
    },
  };
}
