import { useCallback, useEffect, useRef, useState } from 'react';
import type { GateVisit, OnSiteVisits, WaitingStatus } from '@loomtiq/contracts';
import type { GateApi } from './gate-api';
import { useRefreshWhileVisible } from './use-refresh-while-visible';

export type LoadWaiting = (
  expectedReceiptIds: readonly string[],
) => Promise<readonly WaitingStatus[]>;

export type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      visits: readonly GateVisit[];
      nextPageToken: string | null;
      isLoadingMore: boolean;
      hasLoadMoreFailed: boolean;
    };

function waitingMap(rows: readonly WaitingStatus[]): Map<string, WaitingStatus> {
  return new Map(rows.map((row) => [row.expectedReceiptId, row]));
}

function receiptIdsOf(visits: readonly GateVisit[]): string[] {
  return visits.flatMap((visit) => visit.expectedReceipts.map((receipt) => receipt.id));
}

/** One page and the waiting figures of its receipts only. */
async function readPage(api: GateApi, loadWaiting: LoadWaiting, pageToken: string | undefined) {
  const page = await api.onSite(pageToken === undefined ? undefined : { pageToken });
  const ids = receiptIdsOf(page.rows);
  const waiting = ids.length > 0 ? await loadWaiting(ids) : [];
  return { page, waiting };
}

/** A page 1 read that started meanwhile (the list is loading again or failed) wins over the next page. */
function isWaitingForNextPage(
  current: LoadState,
): current is Extract<LoadState, { kind: 'ready' }> {
  return current.kind === 'ready' && current.isLoadingMore;
}

/** Appends the next page, unless a page 1 read started meanwhile. */
function withNextPage(page: OnSiteVisits) {
  return (current: LoadState): LoadState =>
    isWaitingForNextPage(current)
      ? {
          ...current,
          visits: [...current.visits, ...page.rows],
          nextPageToken: page.nextPageToken,
          isLoadingMore: false,
        }
      : current;
}

/** Keeps the vehicles shown and offers to try the next page again. */
function withNextPageFailed(current: LoadState): LoadState {
  return isWaitingForNextPage(current)
    ? { ...current, isLoadingMore: false, hasLoadMoreFailed: true }
    : current;
}

/** The vehicles on site, page by page, with the waiting figures of their receipts. */
export function useOnSiteLoad(api: GateApi, loadWaiting: LoadWaiting) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [waitingByReceipt, setWaitingByReceipt] = useState<Map<string, WaitingStatus>>(
    () => new Map(),
  );

  /** Counts the reloads from page 1 that were applied, so a page asked for before one is dropped. */
  const reloads = useRef(0);

  /** Reads page 1 again and drops the pages added by "Load more". */
  const loadAll = useCallback(
    async (mode: 'full' | 'quiet') => {
      if (mode === 'full') setLoad({ kind: 'loading' });
      try {
        const { page, waiting } = await readPage(api, loadWaiting, undefined);
        reloads.current += 1;
        setWaitingByReceipt(waitingMap(waiting));
        setLoad({
          kind: 'ready',
          visits: page.rows,
          nextPageToken: page.nextPageToken,
          isLoadingMore: false,
          hasLoadMoreFailed: false,
        });
      } catch {
        if (mode === 'full') setLoad({ kind: 'failed' });
      }
    },
    [api, loadWaiting],
  );

  /** Adds the next page, and reads waiting figures for its receipts only. */
  const loadMore = useCallback(async () => {
    if (load.kind !== 'ready' || load.nextPageToken === null || load.isLoadingMore) return;
    const { nextPageToken } = load;
    const reloadsAtStart = reloads.current;
    setLoad({ ...load, isLoadingMore: true, hasLoadMoreFailed: false });
    try {
      const { page, waiting } = await readPage(api, loadWaiting, nextPageToken);
      if (reloads.current !== reloadsAtStart) {
        setLoad((current) =>
          current.kind === 'ready' ? { ...current, isLoadingMore: false } : current,
        );
        return;
      }
      setWaitingByReceipt((current) => new Map([...current, ...waitingMap(waiting)]));
      setLoad(withNextPage(page));
    } catch {
      // The vehicles already shown stay; only the next page failed.
      if (reloads.current === reloadsAtStart) setLoad(withNextPageFailed);
    }
  }, [api, loadWaiting, load]);

  useEffect(() => {
    void loadAll('full');
  }, [loadAll]);

  const refresh = useCallback(() => void loadAll('quiet'), [loadAll]);
  useRefreshWhileVisible(refresh);

  return { load, waitingByReceipt, loadAll, loadMore, refresh };
}
