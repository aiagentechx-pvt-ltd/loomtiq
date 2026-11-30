import { useEffect, useRef, useState } from 'react';

interface Page<Row> {
  rows: readonly Row[];
  nextPageToken: string | null;
}

export type PagedState<Row> =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; rows: readonly Row[]; nextPageToken: string | null; isLoadingMore: boolean };

/**
 * Loads the first page whenever `fetchPage` changes, and appends the next page on `loadMore`.
 * `fetchPage` must keep its identity until the query changes (wrap it in `useCallback`).
 */
export function usePagedLoad<Row>(
  fetchPage: (pageToken: string | undefined) => Promise<Page<Row>>,
) {
  const [state, setState] = useState<PagedState<Row>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const latestFetch = useRef(fetchPage);
  latestFetch.current = fetchPage;

  useEffect(() => {
    let isStale = false;
    setState({ kind: 'loading' });
    fetchPage(undefined).then(
      (page) => {
        if (!isStale) {
          setState({ kind: 'ready', ...page, isLoadingMore: false });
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
    setState({ ...state, isLoadingMore: true });
    fetchPage(nextPageToken).then(
      (page) => {
        if (latestFetch.current === fetchPage) {
          setState({
            kind: 'ready',
            rows: [...rows, ...page.rows],
            nextPageToken: page.nextPageToken,
            isLoadingMore: false,
          });
        }
      },
      () => {
        if (latestFetch.current === fetchPage) {
          setState({ kind: 'failed' });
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
