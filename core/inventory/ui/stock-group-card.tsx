import { useCallback, useState } from 'react';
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
import { keyOfGroup, StockGroupTable, type OpenGroupLines } from './stock-group-table';
import { stockFilterQuery, stockQuery } from './stock-query';
import type { StockFilterValues, StockGrouping } from './stock-filters';

function groupQuery(
  filters: StockFilterValues,
  groupBy: Exclude<StockGrouping, 'none'>,
  pageToken: string | undefined,
): StockGroupQuery {
  return {
    groupBy,
    pageSize: inventoryReadLimits.pageSizeDefault,
    ...stockFilterQuery(filters),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

function useGroupPages(
  api: InventoryReadApi,
  filters: StockFilterValues,
  { groupBy, stockReads }: { groupBy: Exclude<StockGrouping, 'none'>; stockReads: number },
) {
  const fetchPage = useCallback(
    (pageToken: string | undefined) => {
      void stockReads;
      return api.stockGroups(groupQuery(filters, groupBy, pageToken));
    },
    [api, filters, groupBy, stockReads],
  );
  return usePagedLoad(fetchPage);
}

/** What a group adds to the filters. The server has no filter for stock without a lot. */
function groupLineFilter(group: StockGroup): Pick<StockQuery, 'locationId' | 'itemId' | 'lotId'> {
  if (group.groupBy === 'place') return { locationId: group.location.id };
  return { itemId: group.item.id, ...(group.lot === null ? {} : { lotId: group.lot.id }) };
}

function linesOfGroup(group: StockGroup, rows: readonly StockLine[]): StockLine[] {
  if (group.groupBy === 'item_lot' && group.lot === null) {
    return rows.filter((line) => line.lot === null);
  }
  return [...rows];
}

/** The lines of the open group, and none while no group is open. */
function useGroupLines(
  api: InventoryReadApi,
  group: StockGroup | undefined,
  filters: StockFilterValues,
): OpenGroupLines {
  const fetchPage = useCallback(
    async (pageToken: string | undefined) => {
      if (group === undefined) return { rows: [], nextPageToken: null };
      const page = await api.stock({
        ...stockQuery(filters, { pageSize: inventoryReadLimits.pageSizeDefault, pageToken }),
        ...groupLineFilter(group),
      });
      return { rows: linesOfGroup(group, page.rows), nextPageToken: page.nextPageToken };
    },
    [api, filters, group],
  );
  const { state, loadMore, retry } = usePagedLoad<StockLine>(fetchPage);
  return { state, onLoadMore: loadMore, onRetry: retry };
}

function emptyGroups(rowCount: number, isFiltered: boolean, onClearFilters: () => void) {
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
  openLines,
  labels,
  selectedStockKeyId,
  isFiltered,
  onToggleGroup,
  onOpenLine,
  onClearFilters,
  onRetry,
}: {
  state: PagedState<StockGroup>;
  openKey: string | null;
  openLines: OpenGroupLines;
  labels: StateLabels;
  selectedStockKeyId: string | null;
  isFiltered: boolean;
  onToggleGroup: (key: string) => void;
  onOpenLine: (stockKeyId: string) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={onRetry} />;
  }
  const empty = emptyGroups(state.rows.length, isFiltered, onClearFilters);
  if (empty !== null) {
    return empty;
  }
  return (
    <StockGroupTable
      groups={state.rows}
      openKey={openKey}
      openLines={openLines}
      labels={labels}
      selectedStockKeyId={selectedStockKeyId}
      onToggleGroup={onToggleGroup}
      onOpenLine={onOpenLine}
    />
  );
}

export function StockGroupCard({
  api,
  filters,
  groupBy,
  stockReads,
  labels,
  selectedStockKeyId,
  isFiltered,
  onOpenLine,
  onClearFilters,
}: {
  api: InventoryReadApi;
  filters: StockFilterValues;
  groupBy: Exclude<StockGrouping, 'none'>;
  /** Grows after each change of stock: the groups are then read again. */
  stockReads: number;
  labels: StateLabels;
  selectedStockKeyId: string | null;
  isFiltered: boolean;
  onOpenLine: (stockKeyId: string) => void;
  onClearFilters: () => void;
}) {
  const t = useMessages();
  const pages = useGroupPages(api, filters, { groupBy, stockReads });
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openGroup =
    pages.state.kind === 'ready'
      ? pages.state.rows.find((group) => keyOfGroup(group) === openKey)
      : undefined;
  const openLines = useGroupLines(api, openGroup, filters);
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
        openLines={openLines}
        labels={labels}
        selectedStockKeyId={selectedStockKeyId}
        isFiltered={isFiltered}
        onToggleGroup={(key) => {
          setOpenKey(key === openKey ? null : key);
        }}
        onOpenLine={onOpenLine}
        onClearFilters={onClearFilters}
        onRetry={pages.retry}
      />
    </PlanTableCard>
  );
}
