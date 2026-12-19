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
  InlineAlert,
  LoadingState,
  LoadMore,
  PlanTableCard,
  SectionCard,
  type PagedState,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';
import type { InventoryReadApi } from './inventory-read-api';
import type { ChosenPlace } from './put-away-change-cell';
import { PutAwayQueueTable } from './put-away-queue-table';
import type { PlaceFinder } from './use-place-search';
import { usePutAway } from './use-put-away';
import { usePutAwayQueue } from './use-put-away-queue';

export interface PutAwayScreenProps {
  api: InventoryReadApi;
  commands: Pick<InventoryCommandApi, 'putAway'>;
  /** Moves whole pallets. Without it a pallet cannot be picked; loose lines still can. */
  unitCommands?: Pick<HandlingUnitApi, 'putAwayUnits'>;
  /** Finds the storage places stock may be put away to, one page at a time. */
  findPlaces: PlaceFinder;
  /** The user holds `inventory.put-away.save`. */
  canSave: boolean;
}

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

function Results(props: {
  state: PagedState<PutAwayQueueRow>;
  bucket: PutAwayBucket;
  selected: ReadonlySet<string> | null;
  canPickUnits: boolean;
  places: ReadonlyMap<string, ChosenPlace>;
  findPlaces: PlaceFinder;
  onToggle: (rowKey: string) => void;
  onChoosePlace: (rowKey: string, place: ChosenPlace) => void;
  onRetry: () => void;
}) {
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
      findPlaces={props.findPlaces}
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

function BucketTabs(props: { bucket: PutAwayBucket; onSelect: (bucket: PutAwayBucket) => void }) {
  const t = useMessages();
  return (
    <ChipTabs
      aria-label={t('inventory.putAway.tab.label')}
      active={props.bucket}
      onChange={props.onSelect}
      items={putAwayBuckets.map((key) => ({ key, label: t(tabLabelKeys[key]) }))}
    />
  );
}

/** Put away selected (n), turned off with its reason until every picked row has a place. */
function PutAwayFooter(props: {
  putAway: ReturnType<typeof usePutAway>;
  rows: readonly PutAwayQueueRow[];
}) {
  const t = useMessages();
  const { putAway } = props;
  const picked = props.rows.filter((row) => putAway.selected.has(row.rowKey));
  const label = t('inventory.putAway.confirm', { count: picked.length });
  const hasUnplaced = picked.some((row) => !putAway.places.has(row.rowKey));
  return (
    <div className="lq-sticky-actions">
      {picked.length === 0 || hasUnplaced ? (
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

/** The pallets and loose lines received and waiting, by tab, and the move to a storage location. */
export function PutAwayScreen(props: PutAwayScreenProps) {
  const t = useMessages();
  const { bucket, selectBucket, state, counts, loadMore, reload } = usePutAwayQueue(props.api);
  const rows = state.kind === 'ready' ? state.rows : null;
  const putAway = usePutAway(props, reload, rows);
  const title = useQueueTitle(counts, bucket);
  const canPick = props.canSave && bucket === 'released';

  return (
    <>
      {putAway.failure === null ? null : <InlineAlert tone="error" title={putAway.failure} />}
      {putAway.movedCount === null ? null : (
        <InlineAlert
          tone="success"
          title={t('inventory.putAway.done', { count: putAway.movedCount })}
        />
      )}
      <SectionCard
        title={title}
        headerEnd={
          <BucketTabs
            bucket={bucket}
            onSelect={(next) => {
              selectBucket(next);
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
                onLoadMore={loadMore}
              />
            ) : null
          }
        >
          <Results
            state={state}
            bucket={bucket}
            selected={canPick ? putAway.selected : null}
            canPickUnits={props.unitCommands !== undefined}
            places={putAway.places}
            findPlaces={props.findPlaces}
            onToggle={putAway.toggle}
            onChoosePlace={putAway.choosePlace}
            onRetry={reload}
          />
        </PlanTableCard>
      </SectionCard>
      {canPick ? (
        <PutAwayFooter putAway={putAway} rows={state.kind === 'ready' ? state.rows : []} />
      ) : null}
    </>
  );
}
