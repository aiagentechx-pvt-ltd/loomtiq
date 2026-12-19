import { useCallback, useId } from 'react';
import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { ErrorState, LoadingState, LoadMore, usePagedLoad } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { QualityReadApi } from './quality-read-api';
import { WorklistCard } from './worklist-card';
import type { WorklistFilterValues } from './worklist-filters';
import { columnQuery, type BoardState } from './worklist-query';

export interface WorklistColumnProps {
  api: QualityReadApi;
  state: BoardState;
  filters: WorklistFilterValues;
  /** Null while the board does not know it: no chip, never a zero. */
  count: number | null;
  onCounts: (countsByState: WorklistPage['countsByState']) => void;
  onOpenRequest: (row: WorklistRow) => void;
  canMove: boolean;
  onMove: (row: WorklistRow) => void;
}

/** One state of the board, with its own read, its own failure and its own Load more. */
export function WorklistColumn({
  api,
  state: requestState,
  filters,
  count,
  onCounts,
  onOpenRequest,
  canMove,
  onMove,
}: WorklistColumnProps) {
  const t = useMessages();
  const headingId = useId();
  const fetchPage = useCallback(
    async (pageToken: string | undefined) => {
      const page = await api.worklist(columnQuery(requestState, filters, pageToken));
      onCounts(page.countsByState);
      return page;
    },
    [api, requestState, filters, onCounts],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);

  return (
    <section className="lq-kanban-column" aria-labelledby={headingId}>
      <h3 id={headingId}>
        {t(`quality.state.${requestState}`)}{' '}
        {count === null ? null : <span className="lq-count">{count}</span>}
      </h3>
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="quality.error.load" onRetry={retry} />
      ) : null}
      {state.kind === 'ready' && state.rows.length === 0 ? (
        <p>{t('quality.column.empty')}</p>
      ) : null}
      {state.kind === 'ready'
        ? state.rows.map((row) => (
            <WorklistCard
              key={row.requestId}
              row={row}
              onOpenRequest={onOpenRequest}
              canMove={canMove}
              onMove={onMove}
            />
          ))
        : null}
      {state.kind === 'ready' ? (
        <LoadMore
          nextPageToken={state.nextPageToken}
          isLoadingMore={state.isLoadingMore}
          hasFailed={state.hasLoadMoreFailed}
          onLoadMore={loadMore}
        />
      ) : null}
    </section>
  );
}
