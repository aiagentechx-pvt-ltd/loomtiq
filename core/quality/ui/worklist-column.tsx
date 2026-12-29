import { useCallback, useEffect, useRef } from 'react';
import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { BoardColumn, ErrorState, LoadingState, LoadMore, usePagedLoad } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { QualityReadApi } from './quality-read-api';
import { WorklistCard, type WorklistCardProps } from './worklist-card';
import type { WorklistFilterValues } from './worklist-filters';
import { columnQuery, type BoardState } from './worklist-query';

export interface WorklistColumnProps extends Omit<WorklistCardProps, 'api' | 'row'> {
  api: QualityReadApi;
  state: BoardState;
  filters: WorklistFilterValues;
  /** Null while the board does not know it: no chip, never a zero. */
  count: number | null;
  onCounts: (countsByState: WorklistPage['countsByState']) => void;
  /** My work: only requests assigned to the caller or started by them. */
  mine?: boolean;
}

/** The ready column reads "Ready to inspect"; the other columns use the state's own word. */
function columnTitleKey(state: BoardState): MessageKey {
  return state === 'ready' ? 'quality.column.ready' : `quality.state.${state}`;
}

interface ColumnCardsProps extends WorklistColumnProps {
  rows: readonly WorklistRow[];
}

/** The cards of one loaded column. */
function ColumnCards({
  api,
  rows,
  onOpenRequest,
  canMove,
  onMove,
  canDecide = false,
  canInspect = false,
  canAssign = false,
  onStart,
  onOpenInspection,
  onAssign,
}: ColumnCardsProps) {
  return rows.map((row) => (
    <WorklistCard
      api={api}
      key={row.requestId}
      row={row}
      onOpenRequest={onOpenRequest}
      canMove={canMove}
      onMove={onMove}
      canDecide={canDecide}
      canInspect={canInspect}
      canAssign={canAssign}
      onStart={onStart}
      onOpenInspection={onOpenInspection}
      onAssign={onAssign}
    />
  ));
}

/** One state of the board, with its own read, its own failure and its own Load more. */
export function WorklistColumn(props: WorklistColumnProps) {
  const { api, state: requestState, filters, count, onCounts, mine = false } = props;
  const t = useMessages();
  const isShown = useRef(true);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  const fetchPage = useCallback(
    async (pageToken: string | undefined) => {
      const page = await api.worklist(columnQuery(requestState, { ...filters, mine }, pageToken));
      // A read of Team that ends after My work was chosen must not give the board its counts.
      if (isShown.current) {
        onCounts(page.countsByState);
      }
      return page;
    },
    [api, requestState, filters, mine, onCounts],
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
      {state.kind === 'ready' ? <ColumnCards {...props} rows={state.rows} /> : null}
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
