import { useCallback, useMemo, useState } from 'react';
import { inventoryReadLimits, type StockLine, type StockQuery } from '@loomtiq/contracts';
import {
  EmptyState,
  EntityDrawer,
  ErrorState,
  LoadingState,
  LoadMore,
  usePagedLoad,
  useLoaded,
  type PagedState,
} from '@loomtiq/ui/form';
import type { InventoryReadApi } from './inventory-read-api';
import type { StateLabels } from './state-chip';
import { StockDetail } from './stock-detail';
import { noStockFilters, StockFilters, type StockFilterValues } from './stock-filters';
import { StockTable } from './stock-table';
import { useKnownLocations } from './use-known-locations';

export interface StockExplorerProps {
  api: InventoryReadApi;
}

function stockQuery(filters: StockFilterValues, pageToken: string | undefined): StockQuery {
  const search = filters.search.trim();
  return {
    pageSize: inventoryReadLimits.pageSizeDefault,
    ...(search === '' ? {} : { search }),
    ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

interface StockResultsProps {
  state: PagedState<StockLine>;
  labels: StateLabels;
  onOpen: (stockKeyId: string) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

function StockResults({ state, labels, onOpen, onLoadMore, onRetry }: StockResultsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.empty" />;
  }
  return (
    <>
      <StockTable rows={state.rows} labels={labels} onOpen={onOpen} />
      <LoadMore
        nextPageToken={state.nextPageToken}
        isLoadingMore={state.isLoadingMore}
        onLoadMore={onLoadMore}
      />
    </>
  );
}

/** Find stock lines, open one for its detail and ledger. Reads only. */
export function StockExplorer({ api }: StockExplorerProps) {
  const [filters, setFilters] = useState<StockFilterValues>(noStockFilters);
  const [openStockKeyId, setOpenStockKeyId] = useState<string | null>(null);

  const loadStateLabels = useCallback(() => api.stockStateLabels(), [api]);
  const stateLabels = useLoaded(loadStateLabels);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.stock(stockQuery(filters, pageToken)),
    [api, filters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const locations = useKnownLocations(state);
  const states = stateLabels.kind === 'ready' ? stateLabels.value.states : [];
  const labels: StateLabels = useMemo(
    () => new Map(states.map((label) => [label.key, label])),
    [states],
  );

  if (stateLabels.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" />;
  }
  return (
    <>
      <StockFilters values={filters} locations={locations} states={states} onChange={setFilters} />
      <StockResults
        state={stateLabels.kind === 'loading' ? { kind: 'loading' } : state}
        labels={labels}
        onOpen={setOpenStockKeyId}
        onLoadMore={loadMore}
        onRetry={retry}
      />
      <EntityDrawer
        open={openStockKeyId !== null}
        mode="edit"
        readOnly
        width={640}
        titleKey="inventory.detail.title"
        onClose={() => {
          setOpenStockKeyId(null);
        }}
      >
        {openStockKeyId === null ? null : (
          <StockDetail api={api} stockKeyId={openStockKeyId} labels={labels} />
        )}
      </EntityDrawer>
    </>
  );
}
