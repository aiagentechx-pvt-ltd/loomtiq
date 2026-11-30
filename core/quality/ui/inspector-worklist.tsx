import { useCallback, useState } from 'react';
import type { WorklistPage, WorklistQuery, WorklistRow } from '@loomtiq/contracts';
import { EmptyState, ErrorState, LoadingState, LoadMore, usePagedLoad } from '@loomtiq/ui/form';
import type { QualityReadApi } from './quality-read-api';
import { ALL_STATES, StateTabs, type StateTab } from './state-tabs';
import { noWorklistFilters, WorklistFilters, type WorklistFilterValues } from './worklist-filters';
import { WorklistTable } from './worklist-table';

const PAGE_SIZE = 50;

export interface InspectorWorklistProps {
  api: QualityReadApi;
  /** The host decides what opening a request does. */
  onOpenRequest: (row: WorklistRow) => void;
}

function worklistQuery(
  tab: StateTab,
  filters: WorklistFilterValues,
  pageToken: string | undefined,
): WorklistQuery {
  const search = filters.search.trim();
  return {
    pageSize: PAGE_SIZE,
    ...(tab === ALL_STATES ? {} : { state: tab }),
    ...(search === '' ? {} : { search }),
    ...(filters.kind === '' ? {} : { kind: filters.kind }),
    ...(filters.dueTo === '' ? {} : { dueTo: filters.dueTo }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

/** The requests waiting for inspection or a decision, by state. Reads only. */
export function InspectorWorklist({ api, onOpenRequest }: InspectorWorklistProps) {
  const [tab, setTab] = useState<StateTab>(ALL_STATES);
  const [filters, setFilters] = useState<WorklistFilterValues>(noWorklistFilters);
  const [counts, setCounts] = useState<WorklistPage['countsByState']>([]);
  const fetchPage = useCallback(
    async (pageToken: string | undefined) => {
      const page = await api.worklist(worklistQuery(tab, filters, pageToken));
      setCounts(page.countsByState);
      return page;
    },
    [api, tab, filters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);

  return (
    <>
      <WorklistFilters values={filters} onChange={setFilters} />
      <StateTabs active={tab} countsByState={counts} onChange={setTab} />
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="quality.error.load" onRetry={retry} />
      ) : null}
      {state.kind === 'ready' && state.rows.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="quality.empty" />
      ) : null}
      {state.kind === 'ready' && state.rows.length > 0 ? (
        <>
          <WorklistTable rows={state.rows} onOpenRequest={onOpenRequest} />
          <LoadMore
            nextPageToken={state.nextPageToken}
            isLoadingMore={state.isLoadingMore}
            onLoadMore={loadMore}
          />
        </>
      ) : null}
    </>
  );
}
