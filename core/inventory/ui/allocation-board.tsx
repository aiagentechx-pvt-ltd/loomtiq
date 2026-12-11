import { useCallback, useState } from 'react';
import {
  allocationBoardWindows,
  type AllocationBoardQuery,
  type AllocationBoardRow,
} from '@loomtiq/contracts';
import {
  Button,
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
import { AllocateDialog } from './allocate-dialog';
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
  /** The user holds `inventory.allocation.save`. */
  canAllocate: boolean;
}

interface BoardResultsProps extends Pick<AllocationBoardProps, 'issueHref' | 'canAllocate'> {
  state: PagedState<AllocationBoardRow>;
  selected: ReadonlySet<string>;
  onToggle: (requestLineId: string) => void;
  onAllocate: (row: AllocationBoardRow) => void;
  onRetry: () => void;
}

function BoardResults({
  state,
  selected,
  onToggle,
  canAllocate,
  onAllocate,
  issueHref,
  onRetry,
}: BoardResultsProps) {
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
      canAllocate={canAllocate}
      onAllocate={onAllocate}
      issueHref={issueHref}
    />
  );
}

interface BoardToolbarProps {
  window: BoardWindow;
  onWindowChange: (window: BoardWindow) => void;
  canAllocate: boolean;
  /** At least one row is ticked. */
  canAutoAllocate: boolean;
  onAutoAllocate: () => void;
}

function BoardToolbar(props: BoardToolbarProps) {
  const t = useMessages();
  return (
    <>
      <Select
        aria-label={t('inventory.allocation.window')}
        variant="filled"
        value={props.window}
        options={allocationBoardWindows.map((value) => ({
          value,
          label: t(windowLabelKeys[value]),
        }))}
        onChange={props.onWindowChange}
      />
      {props.canAllocate ? (
        <Button primary disabled={!props.canAutoAllocate} onClick={props.onAutoAllocate}>
          {t('inventory.allocation.autoAllocate')}
        </Button>
      ) : null}
    </>
  );
}

function MoreRows(props: { state: PagedState<AllocationBoardRow>; onLoadMore: () => void }) {
  const { state } = props;
  if (state.kind !== 'ready' || state.nextPageToken === null) {
    return null;
  }
  return (
    <LoadMore
      nextPageToken={state.nextPageToken}
      isLoadingMore={state.isLoadingMore}
      onLoadMore={props.onLoadMore}
    />
  );
}

/** The request lines the user has ticked, kept by id. */
function useSelection() {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback((requestLineId: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (!next.delete(requestLineId)) {
        next.add(requestLineId);
      }
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    setSelected(new Set());
  }, []);
  return { selected, toggle, clear };
}

/** The rows whose allocation dialog is open, or null when none is. */
function useAllocating() {
  const [rows, setRows] = useState<readonly AllocationBoardRow[] | null>(null);
  const open = useCallback((picked: readonly AllocationBoardRow[]) => {
    setRows(picked);
  }, []);
  const close = useCallback(() => {
    setRows(null);
  }, []);
  return { rows, open, close };
}

/** Every open request line in the chosen window, with how much of it stock can cover. */
export function AllocationBoard({ api, issueHref, canAllocate }: AllocationBoardProps) {
  const t = useMessages();
  const [window, setWindow] = useState<BoardWindow>('next_7_days');
  const { selected, toggle, clear } = useSelection();
  const allocating = useAllocating();
  const [summaryVersion, setSummaryVersion] = useState(0);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.board({ window, pageSize: BOARD_PAGE_SIZE, pageToken }),
    [api, window],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const rows = state.kind === 'ready' ? state.rows : [];

  function allocated() {
    allocating.close();
    clear();
    setSummaryVersion((version) => version + 1);
    retry();
  }

  return (
    <>
      <AllocationSummaryTiles key={summaryVersion} api={api} window={window} />
      <PlanTableCard
        label={t('inventory.allocation.title')}
        toolbar={
          <BoardToolbar
            window={window}
            onWindowChange={setWindow}
            canAllocate={canAllocate}
            canAutoAllocate={selected.size > 0}
            onAutoAllocate={() => {
              allocating.open(rows.filter((row) => selected.has(row.requestLineId)));
            }}
          />
        }
        footer={<MoreRows state={state} onLoadMore={loadMore} />}
      >
        <BoardResults
          state={state}
          selected={selected}
          onToggle={toggle}
          canAllocate={canAllocate}
          onAllocate={(row) => {
            allocating.open([row]);
          }}
          issueHref={issueHref}
          onRetry={retry}
        />
      </PlanTableCard>
      {allocating.rows === null ? null : (
        <AllocateDialog
          api={api}
          rows={allocating.rows}
          onClose={allocating.close}
          onAllocated={allocated}
        />
      )}
    </>
  );
}
