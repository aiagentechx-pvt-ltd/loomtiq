import { useCallback, useState } from 'react';
import type { AllocationBoardQuery, AllocationBoardRow } from '@loomtiq/contracts';
import {
  ChartLegend,
  EmptyState,
  ErrorState,
  LoadingState,
  PagedLoadMore,
  PlanTableCard,
  SectionCard,
  usePagedLoad,
  type PagedState,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { AllocateDialog } from './allocate-dialog';
import { coverageLegendItems } from './allocation-coverage';
import { AllocationBoardHeaderActions } from './allocation-board-header-actions';
import { AllocationBoardTable } from './allocation-board-table';
import { AllocationHoldsSlot } from './allocation-holds-slot';
import { AllocationSummaryTiles } from './allocation-summary-tiles';
import type { MaterialRequestApi } from './material-request-api';

type BoardWindow = AllocationBoardQuery['window'];

const BOARD_PAGE_SIZE = 50;

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.allocation' }];

export interface AllocationBoardProps {
  api: MaterialRequestApi;
  /** Where the issue screen for a request lives; the host owns routes. */
  issueHref: (materialRequestId: string) => string;
  /** The user holds `inventory.allocation.save`. */
  canAllocate: boolean;
  /** The user holds `inventory.allocation.cancel`. */
  canRelease: boolean;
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

interface AllocationTableCardProps extends BoardResultsProps {
  onLoadMore: () => void;
}

/** The demand card: its legend names the bar's four parts; the footer strip shows only while another page can be read. */
function AllocationTableCard({ onLoadMore, ...results }: AllocationTableCardProps) {
  const t = useMessages();
  const { state } = results;
  const hasNextPage = state.kind === 'ready' && state.nextPageToken !== null;
  return (
    <SectionCard
      title={t('inventory.allocation.demandTitle')}
      headerEnd={<ChartLegend items={coverageLegendItems(t)} />}
    >
      <PlanTableCard
        label={t('inventory.allocation.title')}
        cells="single-line"
        footer={hasNextPage ? <PagedLoadMore state={state} onLoadMore={onLoadMore} /> : null}
      >
        <BoardResults {...results} />
      </PlanTableCard>
      <p className="lq-section-note">{t('inventory.allocation.policyNote')}</p>
    </SectionCard>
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

function useBoardRows(api: MaterialRequestApi, window: BoardWindow) {
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.board({ window, pageSize: BOARD_PAGE_SIZE, pageToken }),
    [api, window],
  );
  return usePagedLoad(fetchPage);
}

/** Every open request line in the chosen window, with how much of it stock can cover. */
export function AllocationBoard({ api, issueHref, canAllocate, canRelease }: AllocationBoardProps) {
  const t = useMessages();
  const [window, setWindow] = useState<BoardWindow>('next_7_days');
  const { selected, toggle, clear } = useSelection();
  const allocating = useAllocating();
  const [summaryVersion, setSummaryVersion] = useState(0);
  const { state, loadMore, retry } = useBoardRows(api, window);
  const rows = state.kind === 'ready' ? state.rows : [];

  function allocated() {
    allocating.close();
    clear();
    setSummaryVersion((version) => version + 1);
    retry();
  }

  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.inventory.allocation"
      subtitle={t('inventory.allocation.subtitle')}
      actions={
        <AllocationBoardHeaderActions
          window={window}
          onWindowChange={setWindow}
          canAllocate={canAllocate}
          canAutoAllocate={selected.size > 0}
          onAutoAllocate={() => {
            allocating.open(rows.filter((row) => selected.has(row.requestLineId)));
          }}
        />
      }
    >
      <AllocationSummaryTiles key={summaryVersion} api={api} window={window} />
      <AllocationTableCard
        state={state}
        selected={selected}
        onToggle={toggle}
        canAllocate={canAllocate}
        onAllocate={(row) => allocating.open([row])}
        issueHref={issueHref}
        onRetry={retry}
        onLoadMore={loadMore}
      />
      <AllocationHoldsSlot
        api={api}
        canRelease={canRelease}
        onReleased={allocated}
        reloadKey={summaryVersion}
      />
      {allocating.rows === null ? null : (
        <AllocateDialog
          api={api}
          rows={allocating.rows}
          onClose={allocating.close}
          onAllocated={allocated}
        />
      )}
    </PageFrame>
  );
}
