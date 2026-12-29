import { useCallback, useEffect, useState } from 'react';
import {
  inventoryReadLimits,
  type StockGroup,
  type StockGroupQuery,
  type StockLine,
  type StockQuery,
} from '@loomtiq/contracts';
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
import type { InventoryReadApi } from './inventory-read-api';
import type { StateLabels } from './state-chip';
import { keyOfGroup, StockGroupTable } from './stock-group-table';
import type { StockFilterValues, StockGrouping } from './stock-filters';

function pageFilters(filters: StockFilterValues): Omit<StockQuery, 'pageSize' | 'pageToken'> {
  const search = filters.search.trim();
  return {
    ...(search === '' ? {} : { search }),
    ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
  };
}

function groupQuery(
  filters: StockFilterValues,
  groupBy: Exclude<StockGrouping, 'none'>,
  pageToken: string | undefined,
): StockGroupQuery {
  return {
    groupBy,
    pageSize: inventoryReadLimits.pageSizeDefault,
    ...pageFilters(filters),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

function useGroupPages(
  api: InventoryReadApi,
  filters: StockFilterValues,
  groupBy: Exclude<StockGrouping, 'none'>,
) {
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.stockGroups(groupQuery(filters, groupBy, pageToken)),
    [api, filters, groupBy],
  );
  return usePagedLoad(fetchPage);
}

function lineQuery(
  group: StockGroup,
  filters: StockFilterValues,
  pageToken: string | undefined,
): StockQuery {
  const place = group.groupBy === 'place' ? { locationId: group.location.id } : {};
  const item = group.groupBy === 'item_lot' ? { itemId: group.item.id } : {};
  const lot = group.groupBy === 'item_lot' && group.lot !== null ? { lotId: group.lot.id } : {};
  return {
    pageSize: inventoryReadLimits.pageSizeDefault,
    ...pageFilters(filters),
    ...place,
    ...item,
    ...lot,
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

function linesOfGroup(group: StockGroup, rows: readonly StockLine[]): StockLine[] {
  if (group.groupBy === 'item_lot' && group.lot === null) {
    return rows.filter((line) => line.lot === null);
  }
  return [...rows];
}

function useGroupLines(
  api: InventoryReadApi,
  group: StockGroup | undefined,
  filters: StockFilterValues,
) {
  const [lines, setLines] = useState<readonly StockLine[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const readPage = useCallback(
    (pageToken: string | undefined, replace: boolean) => {
      if (group === undefined) {
        return;
      }
      void api
        .stock(lineQuery(group, filters, pageToken))
        .then((page) => {
          const kept = linesOfGroup(group, page.rows);
          setLines((current) => (replace ? kept : [...current, ...kept]));
          setNextPageToken(page.nextPageToken);
          setFailed(false);
        })
        .catch(() => {
          setFailed(true);
        })
        .finally(() => {
          setLoadingMore(false);
        });
    },
    [api, filters, group],
  );

  useEffect(() => {
    setLines([]);
    setNextPageToken(null);
    setFailed(false);
    readPage(undefined, true);
  }, [readPage]);

  return {
    lines,
    nextPageToken,
    failed,
    loadingMore,
    loadMore: () => {
      if (nextPageToken === null) {
        return;
      }
      setLoadingMore(true);
      readPage(nextPageToken, false);
    },
    retry: () => {
      setFailed(false);
      readPage(undefined, true);
    },
  };
}

function emptyGroups(
  rowCount: number,
  isFiltered: boolean,
  onClearFilters: () => void,
) {
  if (rowCount === 0 && isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="inventory.empty"
        actionKey="list.clearFilters"
        onAction={onClearFilters}
      />
    );
  }
  if (rowCount === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.empty.nothingYet" />;
  }
  return null;
}

function GroupResults({
  state,
  openKey,
  lineRead,
  labels,
  selectedStockKeyId,
  isFiltered,
  onOpenGroup,
  onOpenLine,
  onClearFilters,
  onRetry,
}: {
  state: PagedState<StockGroup>;
  openKey: string | null;
  lineRead: ReturnType<typeof useGroupLines>;
  labels: StateLabels;
  selectedStockKeyId: string | null;
  isFiltered: boolean;
  onOpenGroup: (key: string) => void;
  onOpenLine: (stockKeyId: string) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed' || lineRead.failed) {
    return (
      <ErrorState
        titleKey="inventory.error.load"
        onRetry={lineRead.failed ? lineRead.retry : onRetry}
      />
    );
  }
  const empty = emptyGroups(state.rows.length, isFiltered, onClearFilters);
  if (empty !== null) {
    return empty;
  }
  return (
    <StockGroupTable
      groups={state.rows}
      openKey={openKey}
      lines={lineRead.lines}
      labels={labels}
      selectedStockKeyId={selectedStockKeyId}
      linePageToken={lineRead.nextPageToken}
      isLoadingMoreLines={lineRead.loadingMore}
      lineLoadFailed={lineRead.failed}
      onOpenGroup={onOpenGroup}
      onOpenLine={onOpenLine}
      onLoadMoreLines={lineRead.loadMore}
    />
  );
}

export function StockGroupCard({
  api,
  filters,
  groupBy,
  labels,
  selectedStockKeyId,
  isFiltered,
  onOpenLine,
  onClearFilters,
}: {
  api: InventoryReadApi;
  filters: StockFilterValues;
  groupBy: Exclude<StockGrouping, 'none'>;
  labels: StateLabels;
  selectedStockKeyId: string | null;
  isFiltered: boolean;
  onOpenLine: (stockKeyId: string) => void;
  onClearFilters: () => void;
}) {
  const t = useMessages();
  const pages = useGroupPages(api, filters, groupBy);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openGroup =
    pages.state.kind === 'ready'
      ? pages.state.rows.find((group) => keyOfGroup(group) === openKey)
      : undefined;
  const lineRead = useGroupLines(api, openGroup, filters);
  const footer =
    pages.state.kind === 'ready' && pages.state.nextPageToken !== null ? (
      <LoadMore
        nextPageToken={pages.state.nextPageToken}
        isLoadingMore={pages.state.isLoadingMore}
        hasFailed={pages.state.hasLoadMoreFailed}
        onLoadMore={pages.loadMore}
      />
    ) : null;
  return (
    <PlanTableCard label={t('inventory.title')} footer={footer}>
      <GroupResults
        state={pages.state}
        openKey={openKey}
        lineRead={lineRead}
        labels={labels}
        selectedStockKeyId={selectedStockKeyId}
        isFiltered={isFiltered}
        onOpenGroup={setOpenKey}
        onOpenLine={onOpenLine}
        onClearFilters={onClearFilters}
        onRetry={pages.retry}
      />
    </PlanTableCard>
  );
}
