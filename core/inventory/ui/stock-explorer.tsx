import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  inventoryReadLimits,
  type StockLine,
  type StockQuery,
  type StockStateLabel,
} from '@loomtiq/contracts';
import {
  EmptyState,
  EntityDrawer,
  ErrorState,
  LoadingState,
  LoadMore,
  PlanTableCard,
  usePagedLoad,
  useLoaded,
  type PagedState,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import type { StateLabels } from './state-chip';
import { StockDetail } from './stock-detail';
import { StockHeaderActions } from './stock-header-actions';
import {
  hasStockFilter,
  noStockFilters,
  StockFilters,
  type StockFilterValues,
} from './stock-filters';
import { StockTable } from './stock-table';
import { useKnownLocations } from './use-known-locations';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.stock' }];

/** How long typing in the search field must pause before stock is asked for. */
const STOCK_SEARCH_DEBOUNCE_MS = 300;

export interface StockExplorerProps {
  api: InventoryReadApi;
  /** Seeds the State filter once. A key with no state label is ignored. */
  initialStateKey?: string;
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
  isFiltered: boolean;
  onOpen: (stockKeyId: string) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}

function StockResults({
  state,
  labels,
  isFiltered,
  onOpen,
  onClearFilters,
  onRetry,
}: StockResultsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length === 0 && isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="inventory.empty"
        actionKey="list.clearFilters"
        onAction={onClearFilters}
      />
    );
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.empty.nothingYet" />;
  }
  return <StockTable rows={state.rows} labels={labels} onOpen={onOpen} />;
}

function stockFooter(state: PagedState<StockLine>, onLoadMore: () => void): ReactNode {
  if (state.kind !== 'ready' || state.nextPageToken === null) {
    return null;
  }
  return (
    <LoadMore
      nextPageToken={state.nextPageToken}
      isLoadingMore={state.isLoadingMore}
      hasFailed={state.hasLoadMoreFailed}
      onLoadMore={onLoadMore}
    />
  );
}

function captionKey(lineCount: number, hasMore: boolean) {
  if (hasMore) return 'inventory.stock.linesShownMore';
  return lineCount === 1 ? 'inventory.stock.linesShown.one' : 'inventory.stock.linesShown';
}

/** How many lines are on screen; nothing until there is a line to count. */
function stockCaption(state: PagedState<StockLine>, t: ReturnType<typeof useMessages>): ReactNode {
  if (state.kind !== 'ready' || state.rows.length === 0) {
    return null;
  }
  const key = captionKey(state.rows.length, state.nextPageToken !== null);
  return <span>{t(key, { count: state.rows.length })}</span>;
}

interface StockLineDrawerProps {
  api: InventoryReadApi;
  /** The line to explain; null keeps the drawer closed. */
  stockKeyId: string | null;
  labels: StateLabels;
  onClose: () => void;
}

function StockLineDrawer({ api, stockKeyId, labels, onClose }: StockLineDrawerProps) {
  return (
    <EntityDrawer
      open={stockKeyId !== null}
      mode="edit"
      readOnly
      width={640}
      titleKey="inventory.detail.title"
      onClose={onClose}
    >
      {stockKeyId === null ? null : (
        <StockDetail api={api} stockKeyId={stockKeyId} labels={labels} />
      )}
    </EntityDrawer>
  );
}

interface StockExplorerBodyProps {
  api: InventoryReadApi;
  states: readonly StockStateLabel[];
  initialStateKey: string | undefined;
}

function seedFilters(
  states: readonly StockStateLabel[],
  initialStateKey: string | undefined,
): StockFilterValues {
  const isKnownState = states.some((label) => label.key === initialStateKey);
  return isKnownState && initialStateKey !== undefined
    ? { ...noStockFilters, stateKey: initialStateKey }
    : noStockFilters;
}

/** The search text once typing has paused; the other filters need no wait. */
function useSettledSearch(search: string): string {
  const [settled, setSettled] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(search);
    }, STOCK_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [search]);
  return settled;
}

function StockExplorerBody({ api, states, initialStateKey }: StockExplorerBodyProps) {
  const t = useMessages();
  const [filters, setFilters] = useState<StockFilterValues>(() =>
    seedFilters(states, initialStateKey),
  );
  const [openStockKeyId, setOpenStockKeyId] = useState<string | null>(null);

  const settledSearch = useSettledSearch(filters.search);
  const { locationId, status, stateKey } = filters;
  // Keyed on the values, so typing in the search field alone does not change what is sent.
  const sentFilters: StockFilterValues = useMemo(
    () => ({ search: settledSearch, locationId, status, stateKey }),
    [settledSearch, locationId, status, stateKey],
  );

  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.stock(stockQuery(sentFilters, pageToken)),
    [api, sentFilters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const locations = useKnownLocations(state);
  const labels: StateLabels = useMemo(
    () => new Map(states.map((label) => [label.key, label])),
    [states],
  );

  return (
    <>
      <StockFilters values={filters} locations={locations} states={states} onChange={setFilters} />
      <PlanTableCard
        label={t('inventory.title')}
        toolbar={stockCaption(state, t)}
        footer={stockFooter(state, loadMore)}
      >
        <StockResults
          state={state}
          labels={labels}
          isFiltered={hasStockFilter(filters)}
          onOpen={setOpenStockKeyId}
          onClearFilters={() => {
            setFilters(noStockFilters);
          }}
          onRetry={retry}
        />
      </PlanTableCard>
      <StockLineDrawer
        api={api}
        stockKeyId={openStockKeyId}
        labels={labels}
        onClose={() => {
          setOpenStockKeyId(null);
        }}
      />
    </>
  );
}

function StockExplorerContent({ api, initialStateKey }: StockExplorerProps) {
  const loadStateLabels = useCallback(() => api.stockStateLabels(), [api]);
  const stateLabels = useLoaded(loadStateLabels);

  if (stateLabels.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" />;
  }
  if (stateLabels.kind === 'loading') {
    return <LoadingState />;
  }
  return (
    <StockExplorerBody
      api={api}
      states={stateLabels.value.states}
      initialStateKey={initialStateKey}
    />
  );
}

/** Find stock lines, open one for its detail and ledger. Reads only. */
export function StockExplorer(props: StockExplorerProps) {
  const t = useMessages();
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.inventory.stock"
      subtitle={t('inventory.subtitle')}
      actions={<StockHeaderActions />}
    >
      <StockExplorerContent {...props} />
    </PageFrame>
  );
}
