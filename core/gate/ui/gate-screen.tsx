import { useCallback, useEffect, useRef, useState } from 'react';
import type { GateVisit, OnSiteVisits, WaitingStatus } from '@loomtiq/contracts';
import {
  ColumnPair,
  ErrorState,
  LoadingState,
  LoadMore,
  PlanTableCard,
  SectionCard,
  Stack,
  type LookupOption,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { FindGatePass } from './arrival-scan';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';
import { GateInForm } from './gate-in-form';
import { OnSiteTable } from './on-site-table';
import { PostingBanner, type PostingIssue } from './posting-banner';
import type { GatePhotoUpload } from './visit-photos';
import type { GateWeightTolerance } from './weight-variance';

/**
 * Waiting figures refresh on load, after each action, and on this interval while the tab is
 * visible; a hidden tab asks for nothing and refreshes once when it is shown again.
 */
export const WAITING_REFRESH_MS = 60_000;

export type LoadWaiting = (
  expectedReceiptIds: readonly string[],
) => Promise<readonly WaitingStatus[]>;

export interface GateScreenProps {
  api: GateApi;
  expectedReceiptChoices: readonly ExpectedReceiptChoice[];
  loadWaiting: LoadWaiting;
  /** The host's gate pass lookup; without it the form has no scan field. */
  findGatePass?: FindGatePass;
  /** Mass units for the two gross weights; the host passes none yet, so the weight fields are off. */
  weightUnits?: readonly LookupOption[];
  /** The vehicle weight tolerance; the host passes none yet, so the variance shows no verdict. */
  weightTolerance?: GateWeightTolerance;
  /** Stores one visit photo; the host passes none yet, so the photo control is off. */
  uploadPhoto?: GatePhotoUpload;
  canRecordGateIn: boolean;
  canRecordGateOut: boolean;
  /** Gate-ins that did not post to the connected system; the host passes none yet. */
  postingIssues?: readonly PostingIssue[];
  onRetryPosting?: (issue: PostingIssue) => void;
}

const gateCrumbs: Crumb[] = [{ labelKey: 'nav.purchasing' }, { labelKey: 'nav.purchasing.gate' }];

type LoadState =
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

/** Reloads from page 1 on the interval while the tab is visible, and when it is shown again. */
function useRefreshWhileVisible(loadAll: (mode: 'full' | 'quiet') => Promise<void>) {
  useEffect(() => {
    const refreshWhileVisible = () => {
      if (document.visibilityState === 'hidden') return;
      void loadAll('quiet');
    };
    const timer = window.setInterval(refreshWhileVisible, WAITING_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshWhileVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhileVisible);
    };
  }, [loadAll]);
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

function useOnSiteLoad(api: GateApi, loadWaiting: LoadWaiting) {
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

  useRefreshWhileVisible(loadAll);

  return { load, waitingByReceipt, loadAll, loadMore };
}

/** "1 vehicle", "{count} vehicles", or "{count} or more vehicles" while another page exists. */
function onSiteCountKey(
  count: number,
  hasMore: boolean,
): 'gate.onSite.count' | 'gate.onSite.countOne' | 'gate.onSite.countMore' {
  if (hasMore) return 'gate.onSite.countMore';
  return count === 1 ? 'gate.onSite.countOne' : 'gate.onSite.count';
}

function OnSiteSection(props: {
  api: GateApi;
  load: LoadState;
  waitingByReceipt: ReadonlyMap<string, WaitingStatus>;
  canRecordGateOut: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  onLoadMore: () => void;
}) {
  const t = useMessages();
  const visits = props.load.kind === 'ready' ? props.load.visits : [];
  const count =
    props.load.kind === 'ready'
      ? t(onSiteCountKey(visits.length, props.load.nextPageToken !== null), {
          count: visits.length,
        })
      : null;
  return (
    <SectionCard title={t('gate.onSite.title')} headerEnd={count}>
      {props.load.kind === 'loading' ? <LoadingState /> : null}
      {props.load.kind === 'failed' ? (
        <ErrorState titleKey="gate.onSite.loadFailed" onRetry={props.onRetry} />
      ) : null}
      {props.load.kind === 'ready' ? (
        <PlanTableCard
          label={t('gate.onSite.title')}
          footer={
            props.load.nextPageToken === null ? undefined : (
              <LoadMore
                nextPageToken={props.load.nextPageToken}
                isLoadingMore={props.load.isLoadingMore}
                hasFailed={props.load.hasLoadMoreFailed}
                onLoadMore={props.onLoadMore}
              />
            )
          }
        >
          <OnSiteTable
            api={props.api}
            visits={visits}
            waitingByReceipt={props.waitingByReceipt}
            canRecordGateOut={props.canRecordGateOut}
            onChanged={props.onRefresh}
          />
        </PlanTableCard>
      ) : null}
    </SectionCard>
  );
}

/**
 * Gate entry: new gate-in, and the vehicles on site with waiting figures.
 * Purchasing data arrives only through `expectedReceiptChoices` and `loadWaiting`.
 */
export function GateScreen({
  api,
  expectedReceiptChoices,
  loadWaiting,
  findGatePass,
  weightUnits,
  weightTolerance,
  uploadPhoto,
  canRecordGateIn,
  canRecordGateOut,
  postingIssues,
  onRetryPosting,
}: GateScreenProps) {
  const t = useMessages();
  const { load, waitingByReceipt, loadAll, loadMore } = useOnSiteLoad(api, loadWaiting);
  const refresh = useCallback(() => {
    void loadAll('quiet');
  }, [loadAll]);

  return (
    <PageFrame crumbs={gateCrumbs} titleKey="gate.title" subtitle={t('gate.subtitle')}>
      <Stack>
        <PostingBanner postingIssues={postingIssues ?? []} onRetryPosting={onRetryPosting} />
        <ColumnPair
          first={
            canRecordGateIn ? (
              <GateInForm
                api={api}
                choices={expectedReceiptChoices}
                findGatePass={findGatePass}
                weightUnits={weightUnits}
                weightTolerance={weightTolerance}
                uploadPhoto={uploadPhoto}
                onRecorded={refresh}
              />
            ) : null
          }
          second={
            <OnSiteSection
              api={api}
              load={load}
              waitingByReceipt={waitingByReceipt}
              canRecordGateOut={canRecordGateOut}
              onRefresh={refresh}
              onRetry={() => void loadAll('full')}
              onLoadMore={() => void loadMore()}
            />
          }
        />
      </Stack>
    </PageFrame>
  );
}
