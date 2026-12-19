import { useState } from 'react';
import { putAwayCommandSchema, type StockLine } from '@loomtiq/contracts';
import {
  branchPlainDate,
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  LoadMore,
  Select,
  useIntentCommandId,
  type PagedState,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure, type InventoryCommandApi } from './http-inventory-command-api';
import type { InventoryReadApi } from './inventory-read-api';
import { PutAwayTable } from './put-away-table';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';
import { usePutAwayStock } from './use-put-away-stock';

export interface PutAwayScreenProps {
  api: InventoryReadApi;
  commands: Pick<InventoryCommandApi, 'putAway'>;
  /** Finds the storage places stock may be put away to, one page at a time. */
  findPlaces: PlaceFinder;
  /** The user holds `inventory.put-away.save`. */
  canSave: boolean;
}

/** Moves the picked lines whole, to one storage location, as one put-away. */
function usePutAway(props: PutAwayScreenProps, reload: () => void) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [toLocationId, setToLocationId] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const ids = useIntentCommandId();

  function toggle(stockKeyId: string) {
    const next = new Set(selected);
    if (!next.delete(stockKeyId)) {
      next.add(stockKeyId);
    }
    setSelected(next);
  }

  async function confirm(rows: readonly StockLine[]) {
    const lines = rows
      .filter((line) => selected.has(line.stockKeyId))
      .map((line) => ({ stockKeyId: line.stockKeyId, quantity: line.onHand, toLocationId }));
    const command = putAwayCommandSchema.safeParse({
      commandId: ids.commandIdFor(JSON.stringify(lines)),
      businessDate: branchPlainDate(new Date(), timeZone),
      lines,
    });
    if (!command.success) {
      setFailure(t('inventory.putAway.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      await props.commands.putAway(command.data);
      ids.finish();
      setSelected(new Set());
      reload();
    } catch (error) {
      setFailure(
        error instanceof InventoryCommandFailure
          ? error.message
          : t('inventory.putAway.error.send'),
      );
    } finally {
      setIsBusy(false);
    }
  }

  return { selected, toggle, toLocationId, setToLocationId, failure, isBusy, confirm };
}

function Results(props: {
  state: PagedState<StockLine>;
  selected: ReadonlySet<string> | null;
  onToggle: (stockKeyId: string) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}) {
  const { state } = props;
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={props.onRetry} />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.putAway.empty" />;
  }
  return (
    <>
      <PutAwayTable rows={state.rows} selected={props.selected} onToggle={props.onToggle} />
      <LoadMore
        nextPageToken={state.nextPageToken}
        isLoadingMore={state.isLoadingMore}
        hasFailed={state.hasLoadMoreFailed}
        onLoadMore={props.onLoadMore}
      />
    </>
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

/** Released stock that still sits in a quality location, and the move to a storage location. */
export function PutAwayScreen(props: PutAwayScreenProps) {
  const t = useMessages();
  const { state, loadMore, reload } = usePutAwayStock(props.api);
  const putAway = usePutAway(props, reload);
  const places = usePlaceSearch(
    props.findPlaces,
    putAway.toLocationId === '' ? undefined : putAway.toLocationId,
  );
  const rows = state.kind === 'ready' ? state.rows : [];
  const canConfirm = putAway.selected.size > 0 && putAway.toLocationId !== '';

  return (
    <>
      {putAway.failure === null ? null : <InlineAlert tone="error" title={putAway.failure} />}
      {props.canSave && places.failed ? (
        <InlineAlert
          tone="error"
          title={t('inventory.putAway.placesFailed')}
          action={{ label: t('list.error.retry'), onClick: () => places.search('') }}
        />
      ) : null}
      {props.canSave ? (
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
            onClick={() => void putAway.confirm(rows)}
          >
            {t('inventory.putAway.confirm')}
          </Button>
        </div>
      ) : null}
      <Results
        state={state}
        selected={props.canSave ? putAway.selected : null}
        onToggle={putAway.toggle}
        onLoadMore={loadMore}
        onRetry={reload}
      />
    </>
  );
}
