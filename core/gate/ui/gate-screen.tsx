import { useCallback, useState } from 'react';
import type { DockDoor, GateStop, GateStopReason } from '@loomtiq/contracts';
import { ColumnPair, InlineAlert, Stack, ViewToggle, type LookupOption } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { FindGatePass } from './arrival-scan';
import { freeDoorsOf, type GateDoors } from './dock-door-select';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';
import { GateInForm } from './gate-in-form';
import { GateOutCard } from './gate-out-card';
import { HeldVehicles } from './held-vehicles-table';
import { HoldVehicleCard, type StopReasonsFailed } from './hold-vehicle-card';
import { OnSiteSection } from './on-site-section';
import {
  BranchPostingsBanner,
  PostingBanner,
  type BranchPostings,
  type PostingIssue,
} from './posting-banner';
import { useHeldStops } from './use-held-stops';
import { useOnSiteLoad, type LoadState, type LoadWaiting } from './use-on-site-load';
import { useRefreshWhileVisible } from './use-refresh-while-visible';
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
  /** Set when the host could not read the reasons: the hold card says so and offers a retry. */
  stopReasonsFailed?: StopReasonsFailed;
  /** Shows the vehicles held at the gate; without it they are not asked for. */
  canViewStops?: boolean;
  canHold?: boolean;
  /** May decide a stop: turn a vehicle away, at once or after it was held, or let a held one in. */
  canTurnAway?: boolean;
  /**
   * The active dock doors of the branch. An empty list turns the door parts off, and they say so. A
   * host passes none at all for a person who may not view doors: Assign dock is then left out.
   */
  dockDoors?: readonly DockDoor[];
  /** The host could not read the doors: the page says so and offers a retry, instead of "not set up". */
  hasDoorsReadFailed?: boolean;
  /** May give a vehicle on site a door, or change it. */
  canAssignDoor?: boolean;
  /**
   * The host reads `dockDoors` again. Called when a vehicle took or left a door, when a door was
   * refused, and on the interval of the waiting figures. It must be the same function on each render.
   */
  onRefreshDoors?: () => void;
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

/** The vehicle whose gate-out figures show; it clears when that vehicle leaves the list. */
function useVehicleSelection(load: LoadState) {
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const selectedVisit =
    load.kind === 'ready' ? load.visits.find((visit) => visit.id === selectedVisitId) : undefined;
  return { selectedVisitId, selectedVisit, select: setSelectedVisitId };
}

/** The doors with what is free now, or none when the branch has no doors. */
function useGateDoors(props: GateScreenProps, load: LoadState) {
  const { dockDoors = [], onRefreshDoors } = props;
  const refreshDoors = useCallback(() => onRefreshDoors?.(), [onRefreshDoors]);
  useRefreshWhileVisible(refreshDoors);
  return { doors: gateDoorsOf(dockDoors, load), refreshDoors };
}

function gateDoorsOf(dockDoors: readonly DockDoor[], load: LoadState): GateDoors | undefined {
  if (dockDoors.length === 0) return undefined;
  const visits = load.kind === 'ready' ? load.visits : [];
  return { all: dockDoors, free: freeDoorsOf(dockDoors, visits) };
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
      canViewDoors={props.dockDoors !== undefined}
      doors={props.doors}
      hasDoorsReadFailed={props.hasDoorsReadFailed}
      onRefused={() => {
        heldStops.refresh();
        props.onRefreshDoors?.();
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

/** Said once for the page: the gate-in and the vehicles on site both need the doors. */
function DoorsReadError({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <InlineAlert
      tone="error"
      title={t('gate.dock.readFailed')}
      action={{ label: t('list.error.retry'), onClick: onRetry }}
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
        stopReasonsFailed={props.stopReasonsFailed}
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
  const { doors, refreshDoors } = useGateDoors(props, load);
  const refreshAll = () => {
    refresh();
    heldStops.refresh();
    refreshDoors();
  };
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
        {props.hasDoorsReadFailed ? <DoorsReadError onRetry={refreshDoors} /> : null}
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
                canAssignDoor={props.canAssignDoor ?? false}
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
