import { useCallback } from 'react';
import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { BoardColumn, ErrorState, LoadingState, LoadMore, usePagedLoad } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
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
  canDecide?: boolean;
  canInspect?: boolean;
  onStart: (row: WorklistRow) => void;
  onOpenInspection: (row: WorklistRow) => void;
}

/** The ready column reads "Ready to inspect"; the other columns use the state's own word. */
function columnTitleKey(state: BoardState): MessageKey {
  return state === 'ready' ? 'quality.column.ready' : `quality.state.${state}`;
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
  canDecide = false,
  canInspect = false,
  onStart,
  onOpenInspection,
}: WorklistColumnProps) {
  const t = useMessages();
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
    <BoardColumn title={t(columnTitleKey(requestState))} count={count}>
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
              api={api}
              key={row.requestId}
              row={row}
              onOpenRequest={onOpenRequest}
              canMove={canMove}
              onMove={onMove}
              canDecide={canDecide}
              canInspect={canInspect}
              onStart={onStart}
              onOpenInspection={onOpenInspection}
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
    </BoardColumn>
  );
}
