import { useCallback, useEffect, useState } from 'react';
import {
  inventoryReadLimits,
  type StockGroup,
  type StockGroupQuery,
  type StockLine,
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

function groupQuery(
  filters: StockFilterValues,
  groupBy: Exclude<StockGrouping, 'none'>,
  pageToken: string | undefined,
): StockGroupQuery {
  const search = filters.search.trim();
  return {
    groupBy,
    pageSize: inventoryReadLimits.pageSizeDefault,
    ...(search === '' ? {} : { search }),
    ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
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

function lineQuery(group: StockGroup): { itemId?: string; lotId?: string; locationId?: string } {
  if (group.groupBy === 'place') {
    return { locationId: group.location.id };
  }
  return {
    itemId: group.item.id,
    ...(group.lot === null ? {} : { lotId: group.lot.id }),
  };
}

function useGroupLines(api: InventoryReadApi, group: StockGroup | undefined) {
  const [lines, setLines] = useState<readonly StockLine[]>([]);
  useEffect(() => {
    if (group === undefined) {
      setLines([]);
      return;
    }
    let current = true;
    void api.stock({ pageSize: inventoryReadLimits.pageSizeMax, ...lineQuery(group) }).then((page) => {
      if (current) {
        setLines(page.rows);
      }
    });
    return () => {
      current = false;
    };
  }, [api, group]);
  return lines;
}

function GroupResults({
  state,
  openKey,
  lines,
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
  lines: readonly StockLine[];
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
  return (
    <StockGroupTable
      groups={state.rows}
      openKey={openKey}
      lines={lines}
      labels={labels}
      selectedStockKeyId={selectedStockKeyId}
      onOpenGroup={onOpenGroup}
      onOpenLine={onOpenLine}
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
  const lines = useGroupLines(api, openGroup);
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
    <PlanTableCard label={t('inventory.stock.groups')} footer={footer}>
      <GroupResults
        state={pages.state}
        openKey={openKey}
        lines={lines}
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
