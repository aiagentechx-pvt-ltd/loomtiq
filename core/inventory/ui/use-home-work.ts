import { useCallback } from 'react';
import {
  inventoryReadLimits,
  type AllocationBoardSummary,
  type PutAwayQueuePage,
  type StockCountRow,
} from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import type { InventoryReadApi } from './inventory-read-api';
import type { MaterialRequestApi } from './material-request-api';
import type { StockCountApi } from './stock-count-api';

/** The days the Ready to issue tile looks ahead. */
const READY_TO_ISSUE_WINDOW = 'next_7_days';

/** How one tile's read stands. `noAccess` means the app gave no way to read it. */
export type HomeRead<Value> =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'noAccess' } | { kind: 'ready'; value: Value };

/** The open counts the tile shows: how many were read and whether more wait on a next page. */
interface OpenCounts {
  rows: readonly StockCountRow[];
  hasMore: boolean;
}

export interface HomeWork {
  putAway: HomeRead<PutAwayQueuePage['counts']>;
  readyToIssue: HomeRead<AllocationBoardSummary>;
  openCounts: HomeRead<OpenCounts>;
  /** The counts waiting for a reviewer, for the Watch out card. */
  inReview: HomeRead<OpenCounts>;
}

/** Turns a read that resolves to null (no way to read it) into `noAccess`. */
function homeRead<Value>(
  read: Exclude<HomeRead<Value | null>, { kind: 'noAccess' }>,
): HomeRead<Value> {
  if (read.kind !== 'ready') {
    return { kind: read.kind };
  }
  return read.value === null ? { kind: 'noAccess' } : { kind: 'ready', value: read.value };
}

/** One page of the counts in the given state, or null when the app gave no way to read them. */
async function readCounts(
  counts: Pick<StockCountApi, 'counts'> | undefined,
  state: StockCountRow['state'],
): Promise<OpenCounts | null> {
  if (!counts) {
    return null;
  }
  const page = await counts.counts({ state, pageSize: inventoryReadLimits.pageSizeMax });
  return { rows: page.rows, hasMore: page.nextPageToken !== null };
}

/**
 * One read for each work tile, each loading and failing on its own. The put-away counts come
 * with the first page of the queue, so one read gives every bucket. A read the app gave no way
 * to make is `noAccess`, with no request.
 */
export function useHomeWork(props: {
  api: InventoryReadApi;
  requests?: Pick<MaterialRequestApi, 'boardSummary'>;
  counts?: Pick<StockCountApi, 'counts'>;
}): HomeWork {
  const { api, requests, counts } = props;
  const putAway = useLoaded(
    useCallback(async () => {
      const page = await api.putAwayQueue({ bucket: 'released', pageSize: 1 });
      return page.counts;
    }, [api]),
  );
  const readyToIssue = useLoaded(
    useCallback(
      () => (requests ? requests.boardSummary(READY_TO_ISSUE_WINDOW) : Promise.resolve(null)),
      [requests],
    ),
  );
  const openCounts = useLoaded(useCallback(() => readCounts(counts, 'counting'), [counts]));
  const inReview = useLoaded(useCallback(() => readCounts(counts, 'review'), [counts]));
  return {
    putAway: homeRead(putAway),
    readyToIssue: homeRead(readyToIssue),
    openCounts: homeRead(openCounts),
    inReview: homeRead(inReview),
  };
}
