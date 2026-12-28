import { useState, type ReactNode } from 'react';
import type { DockDoor, GateStop, GateStopReason, WaitingStatus } from '@loomtiq/contracts';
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
import type { GateDoors } from './dock-door-cell';
import { freeDoorsOf } from './dock-door-select';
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
import { useOnSiteLoad, type LoadState, type LoadWaiting } from './use-on-site-load';
import type { WeightUnitsFailed } from './visit-detail-fields';
import type { GatePhotoUpload } from './visit-photos';
import type { GateWeightTolerance } from './weight-variance';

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
  /** May decide a stop: turn a vehicle away, at once or after it was held, or let a held one in. */
  canTurnAway?: boolean;
  /** The active dock doors of the branch; without any the door parts are off and say so. */
  dockDoors?: readonly DockDoor[];
  /** May give a vehicle on site a door, or change it. */
  canAssignDoor?: boolean;
  /** A vehicle took or left a door, or a door was refused: the host reads `dockDoors` again. */
  onDoorsChanged?: () => void;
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
  doors: GateDoors | undefined;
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
            doors={props.doors}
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

/** The doors with what is free now, or none when the branch has no doors. */
function gateDoorsOf(props: GateScreenProps, load: LoadState): GateDoors | undefined {
  const { dockDoors = [], canAssignDoor = false } = props;
  if (dockDoors.length === 0) return undefined;
  const visits = load.kind === 'ready' ? load.visits : [];
  return { all: dockDoors, free: freeDoorsOf(dockDoors, visits), canAssign: canAssignDoor };
}

type StopSlotProps = GateScreenProps & { heldStops: ReturnType<typeof useHeldStops> };

function heldRowsOf({ state }: ReturnType<typeof useHeldStops>): readonly GateStop[] {
  return state.kind === 'ready' ? state.held.rows : [];
}

interface LettingIn {
  stop: GateStop | null;
  start: (stop: GateStop) => void;
  end: () => void;
  /** A gate-in is being sent or its result is not known: no other vehicle may take the form. */
  isFormLocked: boolean;
  setFormLocked: (isLocked: boolean) => void;
}

/** The held vehicle whose gate-in is being typed. */
function useLettingIn(onStart: () => void): LettingIn {
  const [stop, setStop] = useState<GateStop | null>(null);
  const [isFormLocked, setFormLocked] = useState(false);
  return {
    stop,
    start: (next) => {
      onStart();
      setStop(next);
    },
    end: () => setStop(null),
    isFormLocked,
    setFormLocked,
  };
}

type GateInSlotProps = StopSlotProps & {
  lettingIn: LettingIn;
  doors: GateDoors | undefined;
  onRecorded: () => void;
};

/** New gate-in. It opens afresh for each held vehicle, so nothing typed for another one is mixed in. */
function GateInSlot({ heldStops, lettingIn, ...props }: GateInSlotProps) {
  const { stop, end } = lettingIn;
  return (
    <GateInForm
      key={stop?.id}
      letIn={stop ? { stop, reasons: props.stopReasons ?? [], onCancel: end } : undefined}
      heldStops={heldRowsOf(heldStops)}
      doors={props.doors}
      onRefused={() => {
        heldStops.refresh();
        props.onDoorsChanged?.();
      }}
      onLockedChange={lettingIn.setFormLocked}
      api={props.api}
      choices={props.expectedReceiptChoices}
      findGatePass={props.findGatePass}
      weightUnits={props.weightUnits}
      weightUnitsFailed={props.weightUnitsFailed}
      weightTolerance={props.weightTolerance}
      uploadPhoto={props.uploadPhoto}
      onRecorded={() => {
        end();
        props.onRecorded();
      }}
    />
  );
}

/** How the documents of the branch, and the gate-ins shown here, stand with the connected system. */
function PostingLines({ postings, ...props }: GateScreenProps) {
  return (
    <>
      {postings ? (
        <BranchPostingsBanner postings={postings} onOpenPostings={props.onOpenPostings} />
      ) : null}
      <PostingBanner
        postingIssues={props.postingIssues ?? []}
        onRetryPosting={props.onRetryPosting}
      />
    </>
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

/** What the guard does with a vehicle at the gate: lets it in, holds it, or turns it away. */
function ArrivalCards({ heldStops, lettingIn, onRecorded, ...props }: GateInSlotProps) {
  return (
    <Stack>
      {props.canRecordGateIn ? (
        <GateInSlot
          {...props}
          heldStops={heldStops}
          lettingIn={lettingIn}
          onRecorded={onRecorded}
        />
      ) : null}
      <HoldVehicleCard
        api={props.api}
        choices={props.expectedReceiptChoices}
        stopReasons={props.stopReasons}
        heldStops={heldRowsOf(heldStops)}
        canHold={props.canHold ?? false}
        canTurnAway={props.canTurnAway ?? false}
        uploadPhoto={props.uploadPhoto}
        onChanged={heldStops.refresh}
      />
    </Stack>
  );
}

function HeldVehiclesSlot({
  heldStops,
  lettingIn,
  ...props
}: StopSlotProps & { lettingIn: LettingIn }) {
  if (!props.canViewStops) return null;
  return (
    <HeldVehicles
      api={props.api}
      state={heldStops.state}
      stopReasons={props.stopReasons ?? []}
      canTurnAway={props.canTurnAway ?? false}
      onLetIn={props.canTurnAway && props.canRecordGateIn ? lettingIn.start : undefined}
      isLetInOff={lettingIn.isFormLocked}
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
  const { api, loadWaiting } = props;
  const t = useMessages();
  const { load, waitingByReceipt, loadAll, loadMore, refresh } = useOnSiteLoad(api, loadWaiting);
  const heldStops = useHeldStops(api, props.canViewStops ?? false);
  const refreshAll = () => {
    refresh();
    heldStops.refresh();
    props.onDoorsChanged?.();
  };
  const doors = gateDoorsOf(props, load);
  const [direction, setDirection] = useState<Direction>('in');
  const lettingIn = useLettingIn(() => setDirection('in'));
  const slotProps = { ...props, heldStops, lettingIn, doors };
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
        <PostingLines {...props} />
        <ColumnPair
          first={
            <>
              {/* Hidden, not unmounted, so a half-typed gate-in and a running upload survive a look at Gate out. */}
              <div hidden={direction === 'out'}>
                <ArrivalCards {...slotProps} onRecorded={refreshAll} />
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
                doors={doors}
                selectedVisitId={selectedVisitId}
                onSelect={select}
                below={direction === 'in' ? gateOutCard : undefined}
                onRefresh={refreshAll}
                onRetry={() => void loadAll('full')}
                onLoadMore={() => void loadMore()}
              />
              <HeldVehiclesSlot {...slotProps} />
            </Stack>
          }
        />
      </Stack>
    </PageFrame>
  );
}
