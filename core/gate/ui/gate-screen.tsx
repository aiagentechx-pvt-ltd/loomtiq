import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GateStopReason, GateVisit, OnSiteVisits, WaitingStatus } from '@loomtiq/contracts';
import {
  ColumnPair,
  ErrorState,
  LoadingState,
  LoadMore,
  PlanTableCard,
  SectionCard,
  Stack,
  ViewToggle,
  type LookupOption,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { FindGatePass } from './arrival-scan';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';
import { GateInForm } from './gate-in-form';
import { GateOutCard } from './gate-out-card';
import { HeldVehicles } from './held-vehicles-table';
import { HoldVehicleCard } from './hold-vehicle-card';
import { OnSiteTable } from './on-site-table';
import {
  BranchPostingsBanner,
  PostingBanner,
  type BranchPostings,
  type PostingIssue,
} from './posting-banner';
import { useHeldStops } from './use-held-stops';
import { useRefreshWhileVisible } from './use-refresh-while-visible';
import type { WeightUnitsFailed } from './visit-detail-fields';
import type { GatePhotoUpload } from './visit-photos';
import type { GateWeightTolerance } from './weight-variance';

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
  /** Set when the host could not read the units: the card says so and offers a retry, instead of "not set up". */
  weightUnitsFailed?: WeightUnitsFailed;
  /** The vehicle weight tolerance; the host passes none yet, so the variance shows no verdict. */
  weightTolerance?: GateWeightTolerance;
  /** Stores one visit photo; the host passes none yet, so the photo control is off. */
  uploadPhoto?: GatePhotoUpload;
  canRecordGateIn: boolean;
  canRecordGateOut: boolean;
  /** The edition's reasons to stop a vehicle; without any the hold card is off and says so. */
  stopReasons?: readonly GateStopReason[];
  /** Shows the vehicles held at the gate; without it they are not asked for. */
  canViewStops?: boolean;
  canHold?: boolean;
  /** May turn a vehicle away, at once or after it was held. */
  canTurnAway?: boolean;
  /** Gate-ins that did not post to the connected system; the host passes none yet. */
  postingIssues?: readonly PostingIssue[];
  onRetryPosting?: (issue: PostingIssue) => void;
  /** How the branch's documents stand with the connected system; without it there is no banner for them. */
  postings?: BranchPostings;
  /** Opens the runs of the connected system. */
  onOpenPostings?: () => void;
}

type Direction = 'in' | 'out';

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

  const refresh = useCallback(() => void loadAll('quiet'), [loadAll]);
  useRefreshWhileVisible(refresh);

  return { load, waitingByReceipt, loadAll, loadMore, refresh };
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
  selectedVisitId: string | null;
  onSelect: (visitId: string) => void;
  /** Drawn under the table, inside the card. */
  below?: ReactNode;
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
          label={t('gate.onSite.table')}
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
            selectedVisitId={props.selectedVisitId}
            onSelect={props.onSelect}
            onChanged={props.onRefresh}
          />
        </PlanTableCard>
      ) : null}
      {props.below}
    </SectionCard>
  );
}

/** The vehicle whose gate-out figures show; it clears when that vehicle leaves the list. */
function useVehicleSelection(load: LoadState) {
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const selectedVisit =
    load.kind === 'ready' ? load.visits.find((visit) => visit.id === selectedVisitId) : undefined;
  return { selectedVisitId, selectedVisit, select: setSelectedVisitId };
}

function GateInSlot(props: GateScreenProps & { onRecorded: () => void }) {
  return (
    <GateInForm
      api={props.api}
      choices={props.expectedReceiptChoices}
      findGatePass={props.findGatePass}
      weightUnits={props.weightUnits}
      weightUnitsFailed={props.weightUnitsFailed}
      weightTolerance={props.weightTolerance}
      uploadPhoto={props.uploadPhoto}
      onRecorded={props.onRecorded}
    />
  );
}

function DirectionSwitch(props: {
  direction: Direction;
  onChange: (direction: Direction) => void;
}) {
  const t = useMessages();
  return (
    <ViewToggle<Direction>
      aria-label={t('gate.direction.label')}
      items={[
        { key: 'in', label: t('gate.direction.in') },
        { key: 'out', label: t('gate.direction.out') },
      ]}
      value={props.direction}
      onChange={props.onChange}
    />
  );
}

type StopSlotProps = GateScreenProps & { heldStops: ReturnType<typeof useHeldStops> };

/** What the guard does with a vehicle at the gate: lets it in, holds it, or turns it away. */
function ArrivalCards({
  heldStops,
  onRecorded,
  ...props
}: StopSlotProps & { onRecorded: () => void }) {
  const { state, refresh } = heldStops;
  return (
    <Stack>
      {props.canRecordGateIn ? <GateInSlot {...props} onRecorded={onRecorded} /> : null}
      <HoldVehicleCard
        api={props.api}
        choices={props.expectedReceiptChoices}
        stopReasons={props.stopReasons}
        heldStops={state.kind === 'ready' ? state.held.rows : []}
        canHold={props.canHold ?? false}
        canTurnAway={props.canTurnAway ?? false}
        uploadPhoto={props.uploadPhoto}
        onChanged={refresh}
      />
    </Stack>
  );
}

function HeldVehiclesSlot({ heldStops, ...props }: StopSlotProps) {
  if (!props.canViewStops) return null;
  return (
    <HeldVehicles
      api={props.api}
      state={heldStops.state}
      stopReasons={props.stopReasons ?? []}
      canTurnAway={props.canTurnAway ?? false}
      onChanged={heldStops.refresh}
      onRetry={heldStops.retry}
    />
  );
}

/**
 * Gate entry: new gate-in, a vehicle held or turned away, and the vehicles on site and held.
 * Purchasing data arrives only through `expectedReceiptChoices` and `loadWaiting`.
 */
export function GateScreen(props: GateScreenProps) {
  const { api, loadWaiting, postings } = props;
  const t = useMessages();
  const { load, waitingByReceipt, loadAll, loadMore, refresh } = useOnSiteLoad(api, loadWaiting);
  const heldStops = useHeldStops(api, props.canViewStops ?? false);
  const refreshAll = () => {
    refresh();
    heldStops.refresh();
  };
  const [direction, setDirection] = useState<Direction>('in');
  const { selectedVisitId, selectedVisit, select } = useVehicleSelection(load);
  const gateOutCard = <GateOutCard visit={selectedVisit} inset={direction === 'in'} />;

  return (
    <PageFrame
      crumbs={gateCrumbs}
      titleKey="gate.title"
      subtitle={t('gate.subtitle')}
      actions={<DirectionSwitch direction={direction} onChange={setDirection} />}
    >
      <Stack>
        {postings ? (
          <BranchPostingsBanner postings={postings} onOpenPostings={props.onOpenPostings} />
        ) : null}
        <PostingBanner
          postingIssues={props.postingIssues ?? []}
          onRetryPosting={props.onRetryPosting}
        />
        <ColumnPair
          first={
            <>
              {/* Hidden, not unmounted, so a half-typed gate-in and a running upload survive a look at Gate out. */}
              <div hidden={direction === 'out'}>
                <ArrivalCards {...props} heldStops={heldStops} onRecorded={refreshAll} />
              </div>
              {direction === 'out' ? gateOutCard : null}
            </>
          }
          second={
            <Stack>
              <OnSiteSection
                api={api}
                load={load}
                waitingByReceipt={waitingByReceipt}
                canRecordGateOut={props.canRecordGateOut}
                selectedVisitId={selectedVisitId}
                onSelect={select}
                below={direction === 'in' ? gateOutCard : undefined}
                onRefresh={refreshAll}
                onRetry={() => void loadAll('full')}
                onLoadMore={() => void loadMore()}
              />
              <HeldVehiclesSlot {...props} heldStops={heldStops} />
            </Stack>
          }
        />
      </Stack>
    </PageFrame>
  );
}
