import { useState } from 'react';
import {
  putAwayBuckets,
  type PutAwayBucket,
  type PutAwayQueuePage,
  type PutAwayQueueRow,
} from '@loomtiq/contracts';
import {
  branchPlainDate,
  Button,
  ChipTabs,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  LoadMore,
  PlanTableCard,
  SectionCard,
  Select,
  useIntentCommandId,
  type PagedState,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { HandlingUnitApi } from './http-handling-unit-api';
import { InventoryCommandFailure, type InventoryCommandApi } from './http-inventory-command-api';
import type { InventoryReadApi } from './inventory-read-api';
import { putAwaySends } from './put-away-commands';
import { PutAwayQueueTable } from './put-away-queue-table';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';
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

function toggled(keys: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(keys);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
}

function failureText(error: unknown, fallback: string): string {
  return error instanceof InventoryCommandFailure ? error.message : fallback;
}

/**
 * Moves the picked pallets and loose lines, whole, to one storage location. Pallets and lines are
 * two commands, each with its own id; a retry sends both again and the server replays the one
 * that already went through.
 */
function usePutAway(props: PutAwayScreenProps, reload: () => void) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [toLocationId, setToLocationId] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const unitIds = useIntentCommandId();
  const lineIds = useIntentCommandId();

  function toggle(rowKey: string) {
    setSelected(toggled(selected, rowKey));
  }

  async function confirm(rows: readonly PutAwayQueueRow[]) {
    const sends = putAwaySends({
      picked: rows.filter((row) => selected.has(row.rowKey)),
      toLocationId,
      businessDate: branchPlainDate(new Date(), timeZone),
      unitIds,
      lineIds,
      apis: props,
    });
    if (sends === null) {
      setFailure(t('inventory.putAway.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    let sentCount = 0;
    try {
      for (const send of sends) {
        await send();
        sentCount += 1;
      }
      unitIds.finish();
      lineIds.finish();
      setSelected(new Set());
      reload();
    } catch (error) {
      setFailure(failureText(error, t('inventory.putAway.error.send')));
      if (sentCount > 0) {
        reload();
      }
    } finally {
      setIsBusy(false);
    }
  }

  return {
    selected,
    toggle,
    clear: () => {
      setSelected(new Set());
    },
    toLocationId,
    setToLocationId,
    failure,
    isBusy,
    confirm,
  };
}

function Results(props: {
  state: PagedState<PutAwayQueueRow>;
  bucket: PutAwayBucket;
  selected: ReadonlySet<string> | null;
  canPickUnits: boolean;
  onToggle: (rowKey: string) => void;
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
      onToggle={props.onToggle}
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

/** The destination: a place is found by typing part of its code, and more are loaded on request. */
function DestinationPicker(props: {
  places: ReturnType<typeof usePlaceSearch>;
  value: string;
  onChange: (placeId: string) => void;
}) {
  const t = useMessages();
  const { places } = props;
  return (
    <Select
      aria-label={t('inventory.putAway.destination')}
      placeholder={t('inventory.putAway.chooseDestination')}
      value={props.value === '' ? undefined : props.value}
      options={places.options}
      loading={places.loading}
      hasMore={places.hasMore}
      onSearch={places.search}
      onLoadMore={places.loadMore}
      onChange={props.onChange}
    />
  );
}

/** The alert for places that did not load, and the destination with the Confirm button. */
function DestinationBar(props: {
  putAway: ReturnType<typeof usePutAway>;
  places: ReturnType<typeof usePlaceSearch>;
  rows: readonly PutAwayQueueRow[];
}) {
  const t = useMessages();
  const { putAway, places } = props;
  const canConfirm =
    props.rows.some((row) => putAway.selected.has(row.rowKey)) && putAway.toLocationId !== '';
  return (
    <>
      {places.failed ? (
        <InlineAlert
          tone="error"
          title={t('inventory.putAway.placesFailed')}
          action={{ label: t('list.error.retry'), onClick: () => places.search('') }}
        />
      ) : null}
      <div className="lq-sticky-actions">
        <DestinationPicker
          places={places}
          value={putAway.toLocationId}
          onChange={putAway.setToLocationId}
        />
        <Button
          primary
          disabled={!canConfirm}
          busy={putAway.isBusy}
          onClick={() => void putAway.confirm(props.rows)}
        >
          {t('inventory.putAway.confirm')}
        </Button>
      </div>
    </>
  );
}

/** The pallets and loose lines received and waiting, by tab, and the move to a storage location. */
export function PutAwayScreen(props: PutAwayScreenProps) {
  const t = useMessages();
  const { bucket, selectBucket, state, counts, loadMore, reload } = usePutAwayQueue(props.api);
  const putAway = usePutAway(props, reload);
  const places = usePlaceSearch(
    props.findPlaces,
    putAway.toLocationId === '' ? undefined : putAway.toLocationId,
  );
  const title = useQueueTitle(counts, bucket);
  const canPick = props.canSave && bucket === 'released';

  return (
    <>
      {putAway.failure === null ? null : <InlineAlert tone="error" title={putAway.failure} />}
      {canPick ? (
        <DestinationBar
          putAway={putAway}
          places={places}
          rows={state.kind === 'ready' ? state.rows : []}
        />
      ) : null}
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
            onToggle={putAway.toggle}
            onRetry={reload}
          />
        </PlanTableCard>
      </SectionCard>
    </>
  );
}
