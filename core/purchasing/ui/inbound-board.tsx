import { useCallback, useState, type ReactNode } from 'react';
import type { InboundBoardRow } from '@loomtiq/contracts';
import { purchasingLimits } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  PlanTableCard,
  Stack,
  Tabs,
  usePagedLoad,
  type PagedState,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { DockScheduleCard } from './dock-schedule-card';
import {
  hasInboundFilter,
  InboundFilterRow,
  InboundSearchRow,
  noInboundFilters,
  type InboundFilterValues,
} from './inbound-filters';
import { InboundSummaryTiles, type InboundTileProps } from './inbound-summary-tiles';
import { InboundTable } from './inbound-table';
import {
  boardQuery,
  inboundTabOf,
  inboundTabs,
  isInboundTabKey,
  type InboundTab,
  type InboundTabKey,
} from './inbound-tabs';
import { InboundFrame } from './inbound-frame';
import type { ReplaceReceiptApi } from './packing-list-replace';
import type { InboundPackingListApi, PurchasingReadApi } from './purchasing-read-api';
import {
  useInboundSummary,
  inboundTabCount,
  type InboundSummaryState,
} from './use-inbound-summary';
import { useKnownSuppliers } from './use-known-suppliers';

const tabLabelKeys = {
  active: 'purchasing.tab.active',
  in_transit: 'purchasing.tab.inTransit',
  next_7_days: 'purchasing.tab.next7Days',
  history: 'purchasing.tab.history',
} as const;

function sameBoardFilters(left: InboundFilterValues, right: InboundFilterValues): boolean {
  return (
    left.supplierId === right.supplierId &&
    left.stage === right.stage &&
    left.arrivalFrom === right.arrivalFrom &&
    left.arrivalTo === right.arrivalTo &&
    left.search === right.search
  );
}

/** Keeps the last valid search when the typed search is too long. */
function boardFiltersFrom(
  next: InboundFilterValues,
  previousBoard: InboundFilterValues,
): InboundFilterValues {
  if (next.search.trim().length > purchasingLimits.searchLengthMax) {
    return { ...next, search: previousBoard.search };
  }
  return next;
}

interface InboundResultsProps {
  state: PagedState<InboundBoardRow>;
  isFiltered: boolean;
  emptyTitleKey: InboundTab['emptyTitleKey'];
  onOpenRow: (row: InboundBoardRow) => void;
  onGateIn?: (expectedReceiptId: string) => void;
  onPrintLabels?: (expectedReceiptId: string) => void;
  onOpenGatePass?: (expectedReceiptId: string) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}

function InboundResults({
  state,
  isFiltered,
  emptyTitleKey,
  onOpenRow,
  onGateIn,
  onPrintLabels,
  onOpenGatePass,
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
    return <EmptyState kind="nothing-yet" titleKey={emptyTitleKey} />;
  }
  return (
    <InboundTable
      rows={state.rows}
      onOpenRow={onOpenRow}
      onGateIn={onGateIn}
      onPrintLabels={onPrintLabels}
      onOpenGatePass={onOpenGatePass}
    />
  );
}

interface InboundTabStripProps {
  tabKey: InboundTabKey;
  summary: InboundSummaryState;
  onSelectTab: (key: InboundTabKey) => void;
}

/** Tab counts come from the summary, so search and filters never change them. */
function InboundTabStrip({ tabKey, summary, onSelectTab }: InboundTabStripProps) {
  const t = useMessages();
  return (
    <Tabs
      aria-label={t('purchasing.tab.label')}
      active={tabKey}
      onChange={(key) => {
        if (isInboundTabKey(key)) {
          onSelectTab(key);
        }
      }}
      items={inboundTabs.map((entry) => {
        const label = t(tabLabelKeys[entry.key]);
        const count = inboundTabCount(entry, summary);
        return {
          key: entry.key,
          label: count === null ? label : t('purchasing.tab.counted', { label, count }),
        };
      })}
    />
  );
}

interface InboundBoardToolbarProps {
  tabKey: InboundTabKey;
  tab: InboundTab;
  filters: InboundFilterValues;
  suppliers: readonly SelectOption<string>[];
  summary: InboundSummaryState;
  onSelectTab: (key: InboundTabKey) => void;
  onChangeFilters: (values: InboundFilterValues) => void;
}

function InboundBoardToolbar({
  tabKey,
  tab,
  filters,
  suppliers,
  summary,
  onSelectTab,
  onChangeFilters,
}: InboundBoardToolbarProps) {
  const tabStrip = <InboundTabStrip tabKey={tabKey} summary={summary} onSelectTab={onSelectTab} />;
  if (tab.isSlot) {
    return tabStrip;
  }
  return (
    <>
      <div className="lq-list-toolbar">
        {tabStrip}
        <InboundSearchRow values={filters} onChange={onChangeFilters} />
      </div>
      <InboundFilterRow
        values={filters}
        suppliers={suppliers}
        stageOptions={tab.stageOptions}
        showArrivalDates={tab.arrivalWindow === undefined}
        onChange={onChangeFilters}
      />
    </>
  );
}

function useInboundBoardControls(api: PurchasingReadApi) {
  const [tabKey, setTabKey] = useState<InboundTabKey>('active');
  const [filters, setFilters] = useState<InboundFilterValues>(noInboundFilters);
  const [boardFilters, setBoardFilters] = useState<InboundFilterValues>(noInboundFilters);
  const tab = inboundTabOf(tabKey);

  const applyFilters = useCallback((next: InboundFilterValues) => {
    setFilters(next);
    setBoardFilters((previous) => {
      const candidate = boardFiltersFrom(next, previous);
      return sameBoardFilters(candidate, previous) ? previous : candidate;
    });
  }, []);

  const selectTab = useCallback((key: InboundTabKey) => {
    setTabKey(key);
    setFilters((previous) => {
      const next: InboundFilterValues = {
        ...previous,
        stage: '',
        ...(key === 'next_7_days' ? { arrivalFrom: '', arrivalTo: '' } : {}),
      };
      setBoardFilters((boardPrevious) => {
        const candidate = boardFiltersFrom(next, boardPrevious);
        return sameBoardFilters(candidate, boardPrevious) ? boardPrevious : candidate;
      });
      return next;
    });
  }, []);

  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      tab.isSlot
        ? Promise.resolve({ rows: [], nextPageToken: null })
        : api.inboundBoard(boardQuery(tabKey, boardFilters, pageToken)),
    [api, tab, tabKey, boardFilters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const suppliers = useKnownSuppliers(state);
  const summary = useInboundSummary(api);
  const refresh = () => {
    retry();
    summary.refresh();
  };

  return {
    tabKey,
    tab,
    filters,
    applyFilters,
    selectTab,
    state,
    loadMore,
    retry,
    suppliers,
    summary,
    refresh,
  };
}

export interface InboundBoardProps extends InboundTileProps {
  api: PurchasingReadApi;
  /** When set, the board offers "Upload packing list (Excel)". */
  packingListApi?: InboundPackingListApi;
  /** Lets an upload replace the receipt its document is on; leave it out when the user may not void. */
  replaceApi?: ReplaceReceiptApi;
  /** Opens the entry of a new expected receipt; leave it out when the user may not make one. */
  onNewExpectedReceipt?: () => void;
  /** The host decides where a row goes, such as the receiving screen. */
  onOpenRow: (row: InboundBoardRow) => void;
  /** Takes a vehicle in at the gate for a row's expected receipt; without it rows have no Gate in link. */
  onGateIn?: (expectedReceiptId: string) => void;
  /** Opens the package-label sheet for a row's expected receipt. */
  onPrintLabels?: (expectedReceiptId: string) => void;
  /** Opens the gate pass sheet for a row's expected receipt. */
  onOpenGatePass?: (expectedReceiptId: string) => void;
  /** The gate's dock schedule, from the host, which shows nothing to a user who may not view it. Without it the card says that dock booking is not set up. */
  dockSchedule?: ReactNode;
}

function InboundFooter({
  state,
  onLoadMore,
}: {
  state: ReturnType<typeof useInboundBoardControls>['state'];
  onLoadMore: () => void;
}) {
  if (state.kind !== 'ready' || state.nextPageToken === null) {
    return null;
  }
  return (
    <LoadMore
      nextPageToken={state.nextPageToken}
      isLoadingMore={state.isLoadingMore}
      hasFailed={state.hasLoadMoreFailed}
      onLoadMore={onLoadMore}
    />
  );
}

/** Find what is coming in by tab, supplier, stage, search or arrival date, and open it. */
export function InboundBoard({
  api,
  packingListApi,
  replaceApi,
  onNewExpectedReceipt,
  onOpenRow,
  onGateIn,
  onPrintLabels,
  onOpenGatePass,
  dockSchedule = <DockScheduleCard />,
  ...tiles
}: InboundBoardProps) {
  const t = useMessages();
  const { tabKey, tab, filters, state, suppliers, summary, ...controls } =
    useInboundBoardControls(api);

  return (
    <InboundFrame
      api={api}
      packingListApi={packingListApi}
      replaceApi={replaceApi}
      onImported={controls.refresh}
      onNewExpectedReceipt={onNewExpectedReceipt}
    >
      <Stack>
        <InboundSummaryTiles summary={summary.state} {...tiles} />
        {dockSchedule}
        <PlanTableCard
          label={t('purchasing.title')}
          cells="single-line"
          toolbar={
            <InboundBoardToolbar
              tabKey={tabKey}
              tab={tab}
              filters={filters}
              suppliers={suppliers}
              summary={summary.state}
              onSelectTab={controls.selectTab}
              onChangeFilters={controls.applyFilters}
            />
          }
          footer={<InboundFooter state={state} onLoadMore={controls.loadMore} />}
        >
          <InboundResults
            state={state}
            isFiltered={!tab.isSlot && hasInboundFilter(filters)}
            emptyTitleKey={tab.emptyTitleKey}
            onOpenRow={onOpenRow}
            onGateIn={onGateIn}
            onPrintLabels={onPrintLabels}
            onOpenGatePass={onOpenGatePass}
            onClearFilters={() => controls.applyFilters(noInboundFilters)}
            onRetry={controls.retry}
          />
        </PlanTableCard>
      </Stack>
    </InboundFrame>
  );
}
