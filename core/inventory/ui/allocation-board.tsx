import { useCallback, useState } from 'react';
import {
  allocationBoardWindows,
  type AllocationBoardQuery,
  type AllocationBoardRow,
} from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  PlanTableCard,
  Select,
  usePagedLoad,
  type PagedState,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { AllocationBoardTable } from './allocation-board-table';
import { AllocationSummaryTiles } from './allocation-summary-tiles';
import type { MaterialRequestApi } from './material-request-api';

type BoardWindow = AllocationBoardQuery['window'];

const BOARD_PAGE_SIZE = 50;

const windowLabelKeys = {
  next_7_days: 'inventory.allocation.window.next7Days',
  next_14_days: 'inventory.allocation.window.next14Days',
  all: 'inventory.allocation.window.all',
} as const satisfies Record<BoardWindow, string>;

export interface AllocationBoardProps {
  api: MaterialRequestApi;
  /** Where the issue screen for a request lives; the host owns routes. */
  issueHref: (materialRequestId: string) => string;
}

interface BoardResultsProps extends Pick<AllocationBoardProps, 'issueHref'> {
  state: PagedState<AllocationBoardRow>;
  selected: ReadonlySet<string>;
  onToggle: (requestLineId: string) => void;
  onRetry: () => void;
}

function BoardResults({ state, selected, onToggle, issueHref, onRetry }: BoardResultsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.allocation.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.allocation.empty" />;
  }
  return (
    <AllocationBoardTable
      rows={state.rows}
      selected={selected}
      onToggle={onToggle}
      issueHref={issueHref}
    />
  );
}

/** Every open request line in the chosen window, with how much of it stock can cover. */
export function AllocationBoard({ api, issueHref }: AllocationBoardProps) {
  const t = useMessages();
  const [window, setWindow] = useState<BoardWindow>('next_7_days');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.board({ window, pageSize: BOARD_PAGE_SIZE, pageToken }),
    [api, window],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);

  const toggle = useCallback((requestLineId: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (!next.delete(requestLineId)) {
        next.add(requestLineId);
      }
      return next;
    });
  }, []);

  return (
    <>
      <AllocationSummaryTiles api={api} />
      <PlanTableCard
        label={t('inventory.allocation.title')}
        toolbar={
          <Select
            aria-label={t('inventory.allocation.window')}
            variant="filled"
            value={window}
            options={allocationBoardWindows.map((value) => ({
              value,
              label: t(windowLabelKeys[value]),
            }))}
            onChange={setWindow}
          />
        }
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
        <BoardResults
          state={state}
          selected={selected}
          onToggle={toggle}
          issueHref={issueHref}
          onRetry={retry}
        />
      </PlanTableCard>
    </>
  );
}
