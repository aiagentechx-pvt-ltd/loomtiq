import { useCallback } from 'react';
import {
  inventoryReadLimits,
  type AllocationBoardRow,
  type AllocationBoardSummary,
  type NearlyFullPlaces,
  type PutAwayQueuePage,
  type PutAwayQueueRow,
  type StockCountRow,
} from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import type { InventoryReadApi } from './inventory-read-api';
import type { MaterialRequestApi } from './material-request-api';
import { readAllPages } from './read-all-pages';
import type { StockCountApi } from './stock-count-api';

/** The days the Ready to issue tile and the Next up list look ahead. Overdue requests are in it. */
const REQUESTS_WINDOW = 'next_7_days';

/** How one tile's read stands. `noAccess` means the app gave no way to read it. */
export type HomeRead<Value> =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'noAccess' } | { kind: 'ready'; value: Value };

/** The open counts the tile shows: how many were read and whether more wait on a next page. */
interface OpenCounts {
  rows: readonly StockCountRow[];
  hasMore: boolean;
}

/** The released stock that waits for put-away, with the number of rows in every bucket. */
interface PutAwayWork {
  rows: readonly PutAwayQueueRow[];
  counts: PutAwayQueuePage['counts'];
}

/** The two reads of the allocation board the home makes. */
export type HomeRequestReads = Pick<MaterialRequestApi, 'board' | 'boardSummary'>;

export interface HomeWork {
  putAway: HomeRead<PutAwayWork>;
  readyToIssue: HomeRead<AllocationBoardSummary>;
  /** Every open request line of the coming days, for the Next up list. */
  requestLines: HomeRead<readonly AllocationBoardRow[]>;
  openCounts: HomeRead<OpenCounts>;
  /** The counts waiting for a reviewer, for the Watch out card. */
  inReview: HomeRead<OpenCounts>;
  /** The places that fill up, for the Watch out card. */
  nearlyFull: HomeRead<NearlyFullPlaces>;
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

/** Every released row, because the server does not sort by age; its first page counts all buckets. */
async function readPutAway(api: Pick<InventoryReadApi, 'putAwayQueue'>): Promise<PutAwayWork> {
  const pages = await readAllPages((pageToken) =>
    api.putAwayQueue({
      bucket: 'released',
      pageSize: inventoryReadLimits.pageSizeMax,
      pageToken,
    }),
  );
  return { rows: pages.flatMap((page) => page.rows), counts: pages[0].counts };
}

async function readRequestLines(
  requests: HomeRequestReads | undefined,
): Promise<readonly AllocationBoardRow[] | null> {
  if (!requests) {
    return null;
  }
  const pages = await readAllPages((pageToken) =>
    requests.board({
      window: REQUESTS_WINDOW,
      pageSize: inventoryReadLimits.pageSizeMax,
      pageToken,
    }),
  );
  return pages.flatMap((page) => page.rows);
}

/**
 * The reads of the home, each loading and failing on its own. The tiles, the Next up list and the
 * Watch out card share them. A read the app gave no way
 * to make is `noAccess`, with no request.
 */
export function useHomeWork(props: {
  api: InventoryReadApi;
  requests?: HomeRequestReads;
  counts?: Pick<StockCountApi, 'counts'>;
}): HomeWork {
  const { api, requests, counts } = props;
  const putAway = useLoaded(useCallback(() => readPutAway(api), [api]));
  const readyToIssue = useLoaded(
    useCallback(
      () => (requests ? requests.boardSummary(REQUESTS_WINDOW) : Promise.resolve(null)),
      [requests],
    ),
  );
  const requestLines = useLoaded(useCallback(() => readRequestLines(requests), [requests]));
  const openCounts = useLoaded(useCallback(() => readCounts(counts, 'counting'), [counts]));
  const inReview = useLoaded(useCallback(() => readCounts(counts, 'review'), [counts]));
  const nearlyFull = useLoaded(useCallback(() => api.nearlyFullPlaces(), [api]));
  return {
    putAway: homeRead(putAway),
    readyToIssue: homeRead(readyToIssue),
    requestLines: homeRead(requestLines),
    openCounts: homeRead(openCounts),
    inReview: homeRead(inReview),
    nearlyFull,
  };
}
