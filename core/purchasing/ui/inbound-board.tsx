import { useCallback, useState } from 'react';
import type { InboundBoardQuery, InboundBoardRow } from '@loomtiq/contracts';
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
import {
  hasInboundFilter,
  InboundFilters,
  noInboundFilters,
  type InboundFilterValues,
} from './inbound-filters';
import { InboundSummaryTiles } from './inbound-summary-tiles';
import { InboundTable } from './inbound-table';
import type { PurchasingReadApi } from './purchasing-read-api';
import { useKnownSuppliers } from './use-known-suppliers';

const PAGE_SIZE = 50;

export interface InboundBoardProps {
  api: PurchasingReadApi;
  /** The host decides where a row goes, such as the receiving screen. */
  onOpenRow: (row: InboundBoardRow) => void;
}

function boardQuery(
  filters: InboundFilterValues,
  pageToken: string | undefined,
): InboundBoardQuery {
  return {
    pageSize: PAGE_SIZE,
    ...(filters.supplierId === '' ? {} : { supplierId: filters.supplierId }),
    ...(filters.stage === '' ? {} : { stage: filters.stage }),
    ...(filters.arrivalFrom === '' ? {} : { arrivalFrom: filters.arrivalFrom }),
    ...(filters.arrivalTo === '' ? {} : { arrivalTo: filters.arrivalTo }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

interface InboundResultsProps {
  state: PagedState<InboundBoardRow>;
  isFiltered: boolean;
  onOpenRow: (row: InboundBoardRow) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}

function InboundResults({
  state,
  isFiltered,
  onOpenRow,
  onClearFilters,
  onRetry,
}: InboundResultsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="purchasing.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length === 0 && isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="purchasing.empty"
        actionKey="list.clearFilters"
        onAction={onClearFilters}
      />
    );
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="purchasing.empty.nothingYet" />;
  }
  return <InboundTable rows={state.rows} onOpenRow={onOpenRow} />;
}

/** Find what is coming in by supplier, stage or arrival date, and open it. Reads only. */
export function InboundBoard({ api, onOpenRow }: InboundBoardProps) {
  const t = useMessages();
  const [filters, setFilters] = useState<InboundFilterValues>(noInboundFilters);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.inboundBoard(boardQuery(filters, pageToken)),
    [api, filters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const suppliers = useKnownSuppliers(state);

  return (
    <>
      <InboundSummaryTiles api={api} />
      <PlanTableCard
        label={t('purchasing.title')}
        toolbar={<InboundFilters values={filters} suppliers={suppliers} onChange={setFilters} />}
        footer={
          state.kind === 'ready' && state.nextPageToken !== null ? (
            <LoadMore
              nextPageToken={state.nextPageToken}
              isLoadingMore={state.isLoadingMore}
              onLoadMore={loadMore}
            />
          ) : null
        }
      >
        <InboundResults
          state={state}
          isFiltered={hasInboundFilter(filters)}
          onOpenRow={onOpenRow}
          onClearFilters={() => {
            setFilters(noInboundFilters);
          }}
          onRetry={retry}
        />
      </PlanTableCard>
    </>
  );
}
