import { useCallback, useState } from 'react';
import type { StockCountRow } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  PlanTableCard,
  usePagedLoad,
  type PagedState,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { OpenCountDialog } from './open-count-dialog';
import type { StockCountApi } from './stock-count-api';
import { StockCountListTable } from './stock-count-list-table';
import {
  allStockCountStatesFilter,
  StockCountListToolbar,
  type StockCountStateFilter,
} from './stock-count-list-toolbar';
import type { PlaceFinder } from './use-place-search';

const LIST_PAGE_SIZE = 50;

function ListResults({
  state,
  stateFilter,
  onOpenCount,
  onClearStateFilter,
  onRetry,
}: {
  state: PagedState<StockCountRow>;
  stateFilter: StockCountStateFilter;
  onOpenCount: (stockCountId: string) => void;
  onClearStateFilter: () => void;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.stockCount.error.load" onRetry={onRetry} />;
  }
  const isFiltered = stateFilter !== allStockCountStatesFilter;
  if (state.rows.length === 0 && isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="inventory.stockCount.empty.filter"
        actionKey="list.clearFilters"
        onAction={onClearStateFilter}
      />
    );
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.stockCount.empty" />;
  }
  return <StockCountListTable rows={state.rows} onOpenCount={onOpenCount} />;
}

function MoreRows(props: { state: PagedState<StockCountRow>; onLoadMore: () => void }) {
  const { state } = props;
  if (state.kind !== 'ready' || state.nextPageToken === null) {
    return null;
  }
  return (
    <LoadMore
      nextPageToken={state.nextPageToken}
      isLoadingMore={state.isLoadingMore}
      onLoadMore={props.onLoadMore}
    />
  );
}

export interface StockCountListProps {
  api: StockCountApi;
  canOpen: boolean;
  onOpenCount: (stockCountId: string) => void;
  /** Finds the places a count may cover, one page at a time (the server's default page size). */
  findPlaces: PlaceFinder;
}

/** Every stock count with its state and scope; the in-charge opens one or starts a new count. */
export function StockCountList({ api, canOpen, onOpenCount, findPlaces }: StockCountListProps) {
  const t = useMessages();
  const [stateFilter, setStateFilter] = useState<StockCountStateFilter>(allStockCountStatesFilter);
  const [dialogOpen, setDialogOpen] = useState(false);
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.counts({
        pageSize: LIST_PAGE_SIZE,
        pageToken,
        ...(stateFilter === allStockCountStatesFilter ? {} : { state: stateFilter }),
      }),
    [api, stateFilter],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);

  return (
    <>
      <PlanTableCard
        label={t('inventory.stockCount.list.title')}
        toolbar={
          <StockCountListToolbar
            stateFilter={stateFilter}
            onStateFilterChange={setStateFilter}
            canOpen={canOpen}
            onOpen={() => {
              setDialogOpen(true);
            }}
          />
        }
        footer={<MoreRows state={state} onLoadMore={loadMore} />}
      >
        <ListResults
          state={state}
          stateFilter={stateFilter}
          onOpenCount={onOpenCount}
          onClearStateFilter={() => {
            setStateFilter(allStockCountStatesFilter);
          }}
          onRetry={retry}
        />
      </PlanTableCard>
      {dialogOpen ? (
        <OpenCountDialog
          api={api}
          findPlaces={findPlaces}
          onClose={() => {
            setDialogOpen(false);
          }}
          onOpened={() => {
            setDialogOpen(false);
            retry();
          }}
        />
      ) : null}
    </>
  );
}
