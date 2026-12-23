import { useEffect, useState } from 'react';
import {
  putAwayBuckets,
  type PutAwayBucket,
  type PutAwayQueuePage,
  type PutAwayQueueRow,
} from '@loomtiq/contracts';
import {
  Button,
  ChipTabs,
  DisabledReason,
  EmptyState,
  ErrorState,
  HeldCommandNotice,
  InlineAlert,
  LoadingState,
  LoadMore,
  MainAside,
  PlanTableCard,
  SectionCard,
  type PagedState,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';
import type { PlaceRuleApi } from './http-place-rule-api';
import type { InventoryReadApi } from './inventory-read-api';
import type { ChosenPlace } from './put-away-change-cell';
import { PutAwayHeaderActions } from './put-away-header-actions';
import { PutAwayQueueTable, type PutAwayQueueTableProps } from './put-away-queue-table';
import { PutAwaySideColumn } from './put-away-side-column';
import type { PlaceFinder } from './use-place-search';
import { usePutAway } from './use-put-away';
import { usePutAwayQueue } from './use-put-away-queue';
import { usePutAwaySuggestions, type PutAwaySuggestions } from './use-put-away-suggestions';

export interface PutAwayScreenProps {
  api: InventoryReadApi;
  commands: Pick<InventoryCommandApi, 'putAway'>;
  /** Moves whole pallets. Without it a pallet cannot be picked; loose lines still can. */
  unitCommands?: Pick<HandlingUnitApi, 'putAwayUnits'>;
  /** Finds the storage places stock may be put away to, one page at a time. */
  findPlaces: PlaceFinder;
  /** Suggests a place for each pallet. Without it the table shows no suggestion and no Accept. */
  placeRules?: Pick<PlaceRuleApi, 'suggest'>;
  /** The user holds `inventory.put-away.save`. */
  canSave: boolean;
}

const crumbs: Crumb[] = [{ labelKey: 'nav.purchasing' }, { labelKey: 'nav.purchasing.putAway' }];

const tabLabelKeys = {
  released: 'inventory.putAway.tab.released',
  to_inspection: 'inventory.putAway.tab.toInspection',
  qc_hold: 'inventory.putAway.tab.qcHold',
} as const satisfies Record<PutAwayBucket, string>;

const emptyTitleKeys = {
  released: 'inventory.putAway.empty',
  to_inspection: 'inventory.putAway.empty.toInspection',
  qc_hold: 'inventory.putAway.empty.qcHold',
} as const satisfies Record<PutAwayBucket, string>;

type ResultsProps = Omit<PutAwayQueueTableProps, 'rows'> & {
  state: PagedState<PutAwayQueueRow>;
  bucket: PutAwayBucket;
  onRetry: () => void;
};

function Results(props: ResultsProps) {
  const { state } = props;
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={props.onRetry} />;
  }
  if (state.rows.some((row) => row.bucket !== props.bucket)) {
    return <LoadingState />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey={emptyTitleKeys[props.bucket]} />;
  }
  return (
    <PutAwayQueueTable
      rows={state.rows}
      selected={props.selected}
      canPickUnits={props.canPickUnits}
      places={props.places}
      isLocked={props.isLocked}
      findPlaces={props.findPlaces}
      suggestions={props.suggestions}
      refusal={props.refusal}
      onToggle={props.onToggle}
      onChoosePlace={props.onChoosePlace}
    />
  );
}

/** "Pallets ready (n)" with the open tab's count, or without it until the first page is in. */
function useQueueTitle(counts: PutAwayQueuePage['counts'] | null, bucket: PutAwayBucket): string {
  const t = useMessages();
  return counts === null
    ? t('inventory.putAway.heading')
    : t('inventory.putAway.headingCount', { count: counts[bucket] });
}

function BucketTabs(props: {
  bucket: PutAwayBucket;
  isLocked: boolean;
  onSelect: (bucket: PutAwayBucket) => void;
}) {
  const t = useMessages();
  return (
    <ChipTabs
      aria-label={t('inventory.putAway.tab.label')}
      active={props.bucket}
      disabled={props.isLocked}
      onChange={props.onSelect}
      items={putAwayBuckets.map((key) => ({ key, label: t(tabLabelKeys[key]) }))}
    />
  );
}

/** The place id suggested for each pallet row that has one, by row key. */
function suggestedPlaceIdsOf(
  rows: readonly PutAwayQueueRow[],
  suggestions: PutAwaySuggestions | null,
): ReadonlyMap<string, string> {
  return new Map(
    rows.flatMap((row) => {
      const placeId =
        row.kind === 'handling_unit'
          ? suggestions?.byUnitId.get(row.handlingUnit.id)?.place?.id
          : undefined;
      return placeId === undefined ? [] : [[row.rowKey, placeId] as const];
    }),
  );
}

/**
 * Accept suggestions (n): puts the picked pallets away to their suggested places, except a row
 * given a place with Change, which keeps it. Turned off with its reason while a picked row has
 * neither.
 */
function AcceptSuggestionsButton(props: {
  putAway: ReturnType<typeof usePutAway>;
  picked: readonly PutAwayQueueRow[];
  suggestedPlaceIds: ReadonlyMap<string, string>;
}) {
  const t = useMessages();
  const { putAway, picked, suggestedPlaceIds } = props;
  const { heldRowCount } = putAway;
  const label = t('inventory.putAway.accept', { count: heldRowCount ?? picked.length });
  const hasUnplaced = picked.some(
    (row) => !putAway.places.has(row.rowKey) && !suggestedPlaceIds.has(row.rowKey),
  );
  if (heldRowCount === null && (picked.length === 0 || hasUnplaced)) {
    return (
      <DisabledReason
        reason={t(
          picked.length === 0
            ? 'inventory.putAway.reason.nothingPicked'
            : 'inventory.putAway.accept.reason.noSuggestion',
        )}
      >
        {label}
      </DisabledReason>
    );
  }
  return (
    <Button busy={putAway.isBusy} onClick={() => void putAway.confirm(suggestedPlaceIds)}>
      {label}
    </Button>
  );
}

/** Put away selected (n), which sends a put-away whose result is not known again; turned off with its reason until every picked row has a place. */
function PutAwayFooter(props: {
  putAway: ReturnType<typeof usePutAway>;
  rows: readonly PutAwayQueueRow[];
  suggestions: PutAwaySuggestions | null;
}) {
  const t = useMessages();
  const { putAway } = props;
  const picked = props.rows.filter((row) => putAway.selected.has(row.rowKey));
  const { heldRowCount } = putAway;
  const label = t('inventory.putAway.confirm', { count: heldRowCount ?? picked.length });
  const hasUnplaced = picked.some((row) => !putAway.places.has(row.rowKey));
  return (
    <div className="lq-sticky-actions">
      {props.suggestions === null ? null : (
        <AcceptSuggestionsButton
          putAway={putAway}
          picked={picked}
          suggestedPlaceIds={suggestedPlaceIdsOf(props.rows, props.suggestions)}
        />
      )}
      {heldRowCount === null && (picked.length === 0 || hasUnplaced) ? (
        <DisabledReason
          primary
          reason={t(
            picked.length === 0
              ? 'inventory.putAway.reason.nothingPicked'
              : 'inventory.putAway.reason.noPlace',
          )}
        >
          {label}
        </DisabledReason>
      ) : (
        <Button primary busy={putAway.isBusy} onClick={() => void putAway.confirm()}>
          {label}
        </Button>
      )}
    </div>
  );
}

/** What the footnote says: that no rules are set up, or how a suggestion is chosen. */
function QueueFootnote({ hasSuggestions }: { hasSuggestions: boolean }) {
  const t = useMessages();
  return (
    <p className="lq-section-note">
      {t(hasSuggestions ? 'inventory.putAway.footnote.suggested' : 'inventory.putAway.footnote')}
    </p>
  );
}

/** The queue card: "Pallets ready (n)", the tabs, the table and the footnote under it. */
function QueueCard(props: {
  screen: PutAwayScreenProps;
  queue: ReturnType<typeof usePutAwayQueue>;
  putAway: ReturnType<typeof usePutAway>;
  canPick: boolean;
  suggestions: PutAwaySuggestions | null;
  onChoosePlace: (rowKey: string, place: ChosenPlace) => void;
}) {
  const t = useMessages();
  const { screen, queue, putAway } = props;
  const { bucket, state } = queue;
  const title = useQueueTitle(queue.counts, bucket);
  return (
    <SectionCard
      title={title}
      headerEnd={
        <BucketTabs
          bucket={bucket}
          // Another tab would clear the rows of a put-away that is on its way or not known.
          isLocked={putAway.isLocked}
          onSelect={(next) => {
            queue.selectBucket(next);
            putAway.clear();
          }}
        />
      }
    >
      <PlanTableCard
        label={t('inventory.putAway.table')}
        footer={
          state.kind === 'ready' && state.nextPageToken !== null ? (
            <LoadMore
              nextPageToken={state.nextPageToken}
              isLoadingMore={state.isLoadingMore}
              hasFailed={state.hasLoadMoreFailed}
              onLoadMore={queue.loadMore}
            />
          ) : null
        }
      >
        <Results
          state={state}
          bucket={bucket}
          selected={props.canPick ? putAway.selected : null}
          canPickUnits={screen.unitCommands !== undefined}
          places={putAway.places}
          isLocked={putAway.isLocked}
          findPlaces={screen.findPlaces}
          suggestions={props.suggestions}
          refusal={putAway.rowRefusal}
          onToggle={putAway.toggle}
          onChoosePlace={props.onChoosePlace}
          onRetry={queue.reload}
        />
      </PlanTableCard>
      <QueueFootnote hasSuggestions={props.suggestions !== null} />
    </SectionCard>
  );
}

/** An earlier put-away with no known result, and what the last one left to say. */
function PutAwayNotices({ putAway }: { putAway: ReturnType<typeof usePutAway> }) {
  const t = useMessages();
  return (
    <>
      <HeldCommandNotice
        offer={putAway.offer}
        isBusy={putAway.isBusy}
        onSendAgain={() => void putAway.confirm()}
        onDrop={putAway.drop}
      />
      {putAway.failure === null ? null : <InlineAlert tone="error" title={putAway.failure} />}
      {putAway.movedCount === null ? null : (
        <InlineAlert
          tone="success"
          title={t('inventory.putAway.done', { count: putAway.movedCount })}
        />
      )}
    </>
  );
}

/** Counts the put-aways that moved rows, so the Rack card reads its rack again after each. */
function usePutAwayCount(movedCount: number | null): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (movedCount !== null) {
      setCount((before) => before + 1);
    }
  }, [movedCount]);
  return count;
}

/** The pallets and loose lines received and waiting, by tab, and the move to a storage location. */
export function PutAwayScreen(props: PutAwayScreenProps) {
  const t = useMessages();
  const queue = usePutAwayQueue(props.api);
  const { bucket, state, reload } = queue;
  const putAway = usePutAway(props, reload, state.kind === 'ready' ? state.rows : null);
  const canPick = props.canSave && bucket === 'released';
  const [rackRowKey, setRackRowKey] = useState<string | null>(null);
  const rackPlaceId = rackRowKey === null ? null : (putAway.places.get(rackRowKey)?.id ?? null);
  const putAwayCount = usePutAwayCount(putAway.movedCount);
  const suggestions = usePutAwaySuggestions(
    props.placeRules,
    state.kind === 'ready' ? state.rows : null,
  );

  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.purchasing.putAway"
      subtitle={t('inventory.putAway.subtitle')}
      actions={<PutAwayHeaderActions />}
    >
      <PutAwayNotices putAway={putAway} />
      <MainAside
        main={
          <QueueCard
            screen={props}
            queue={queue}
            putAway={putAway}
            canPick={canPick}
            suggestions={suggestions}
            onChoosePlace={(rowKey, place) => {
              setRackRowKey(rowKey);
              putAway.choosePlace(rowKey, place);
            }}
          />
        }
        aside={
          <PutAwaySideColumn api={props.api} placeId={rackPlaceId} refreshToken={putAwayCount} />
        }
      />
      {canPick ? (
        <PutAwayFooter
          putAway={putAway}
          rows={state.kind === 'ready' ? state.rows : []}
          suggestions={suggestions}
        />
      ) : null}
    </PageFrame>
  );
}
