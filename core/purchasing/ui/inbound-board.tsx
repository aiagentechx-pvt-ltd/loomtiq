import { useCallback, useState } from 'react';
import type { InboundBoardQuery, InboundBoardRow } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  usePagedLoad,
  type PagedState,
} from '@loomtiq/ui/form';
import { InboundFilters, noInboundFilters, type InboundFilterValues } from './inbound-filters';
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
  onOpenRow: (row: InboundBoardRow) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

function InboundResults({ state, onOpenRow, onLoadMore, onRetry }: InboundResultsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="purchasing.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="purchasing.empty" />;
  }
  return (
    <>
      <InboundTable rows={state.rows} onOpenRow={onOpenRow} />
      <LoadMore
        nextPageToken={state.nextPageToken}
        isLoadingMore={state.isLoadingMore}
        onLoadMore={onLoadMore}
      />
    </>
  );
}

/** Find what is coming in by supplier, stage or arrival date, and open it. Reads only. */
export function InboundBoard({ api, onOpenRow }: InboundBoardProps) {
  const [filters, setFilters] = useState<InboundFilterValues>(noInboundFilters);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.inboundBoard(boardQuery(filters, pageToken)),
    [api, filters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const suppliers = useKnownSuppliers(state);

  return (
    <>
      <InboundFilters values={filters} suppliers={suppliers} onChange={setFilters} />
      <InboundResults state={state} onOpenRow={onOpenRow} onLoadMore={loadMore} onRetry={retry} />
    </>
  );
}
