import { useEffect, useRef, useState } from 'react';
import { inventoryReadLimits, type MovementLine, type MovementView } from '@loomtiq/contracts';
import type { InventoryReadApi } from './inventory-read-api';

type MovementLoad =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'not-found' }
  | {
      kind: 'ready';
      /** The header of the first page; each page repeats it. */
      movement: MovementView;
      lines: readonly MovementLine[];
      nextPageToken: string | null;
      isLoadingMore: boolean;
      /** The last next page failed; the lines and the token are kept, so asking again retries it. */
      hasLoadMoreFailed: boolean;
    };

type ReadyMovement = Extract<MovementLoad, { kind: 'ready' }>;

function firstPage(movement: MovementView | null): MovementLoad {
  if (movement === null) {
    return { kind: 'not-found' };
  }
  return {
    kind: 'ready',
    movement,
    lines: movement.lines,
    nextPageToken: movement.nextPageToken,
    isLoadingMore: false,
    hasLoadMoreFailed: false,
  };
}

function withNextPage(loaded: ReadyMovement, page: MovementView | null): MovementLoad {
  if (page === null) {
    return { ...loaded, isLoadingMore: false, hasLoadMoreFailed: true };
  }
  return {
    ...loaded,
    lines: [...loaded.lines, ...page.lines],
    nextPageToken: page.nextPageToken,
    isLoadingMore: false,
    hasLoadMoreFailed: false,
  };
}

/** One movement: the header from the first page, and the lines of every page loaded so far. */
export function useMovement(api: InventoryReadApi, movementId: string) {
  const [state, setState] = useState<MovementLoad>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  /** Bumped by every first-page load, so a next page asked for before it is dropped. */
  const firstPageLoads = useRef(0);

  useEffect(() => {
    let isStale = false;
    firstPageLoads.current += 1;
    setState({ kind: 'loading' });
    api.movement(movementId, { pageSize: inventoryReadLimits.pageSizeDefault }).then(
      (movement) => {
        if (!isStale) {
          setState(firstPage(movement));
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
  }, [api, movementId, attempt]);

  function loadMore() {
    if (state.kind !== 'ready' || state.nextPageToken === null || state.isLoadingMore) {
      return;
    }
    const loadsWhenAsked = firstPageLoads.current;
    const query = { pageSize: inventoryReadLimits.pageSizeDefault, pageToken: state.nextPageToken };
    const loaded = state;
    setState({ ...state, isLoadingMore: true, hasLoadMoreFailed: false });
    api.movement(movementId, query).then(
      (page) => {
        if (firstPageLoads.current === loadsWhenAsked) {
          setState(withNextPage(loaded, page));
        }
      },
      () => {
        if (firstPageLoads.current === loadsWhenAsked) {
          setState({ ...loaded, hasLoadMoreFailed: true });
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
