import { useCallback, useState } from 'react';
import type { InboundBoardRow, PackingListCommitResult } from '@loomtiq/contracts';
import { purchasingLimits } from '@loomtiq/contracts';
import {
  Button,
  ChipTabs,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  LoadMore,
  PlanTableCard,
  usePagedLoad,
  type PagedState,
  type SelectOption,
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
import {
  boardQuery,
  inboundTabOf,
  inboundTabs,
  type InboundTab,
  type InboundTabKey,
} from './inbound-tabs';
import { packageCountTotal } from './package-counts';
import { PackingListUpload } from './packing-list-upload';
import type { PurchasingPackingListApi, PurchasingReadApi } from './purchasing-read-api';
import { useKnownSuppliers } from './use-known-suppliers';

const tabLabelKeys = {
  active: 'purchasing.tab.active',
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
  onSelectTab: (key: InboundTabKey) => void;
}

function InboundTabStrip({ tabKey, onSelectTab }: InboundTabStripProps) {
  const t = useMessages();
  return (
    <ChipTabs
      aria-label={t('purchasing.tab.label')}
      active={tabKey}
      onChange={onSelectTab}
      items={inboundTabs.map((entry) => ({
        key: entry.key,
        label: t(tabLabelKeys[entry.key]),
      }))}
    />
  );
}

interface InboundBoardToolbarProps {
  tabKey: InboundTabKey;
  tab: InboundTab;
  filters: InboundFilterValues;
  suppliers: readonly SelectOption<string>[];
  onSelectTab: (key: InboundTabKey) => void;
  onChangeFilters: (values: InboundFilterValues) => void;
}

function InboundBoardToolbar({
  tabKey,
  tab,
  filters,
  suppliers,
  onSelectTab,
  onChangeFilters,
}: InboundBoardToolbarProps) {
  return (
    <>
      <InboundTabStrip tabKey={tabKey} onSelectTab={onSelectTab} />
      <InboundFilters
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
      api.inboundBoard(boardQuery(tabKey, boardFilters, pageToken)),
    [api, tabKey, boardFilters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const suppliers = useKnownSuppliers(state);

  return { tabKey, tab, filters, applyFilters, selectTab, state, loadMore, retry, suppliers };
}

export interface InboundBoardProps {
  api: PurchasingReadApi;
  /** When set, the board offers "Upload packing list (Excel)". */
  packingListApi?: PurchasingPackingListApi;
  /** The host decides where a row goes, such as the receiving screen. */
  onOpenRow: (row: InboundBoardRow) => void;
  /** Takes a vehicle in at the gate for a row's expected receipt; without it rows have no Gate in link. */
  onGateIn?: (expectedReceiptId: string) => void;
  /** Opens the package-label sheet for a row's expected receipt. */
  onPrintLabels?: (expectedReceiptId: string) => void;
  /** Opens the gate pass sheet for a row's expected receipt. */
  onOpenGatePass?: (expectedReceiptId: string) => void;
}

const PACKING_LIST_BOARD_LOOKUP_SIZE = 100;

async function packageCountFromBoard(
  boardApi: PurchasingReadApi,
  result: PackingListCommitResult,
): Promise<number> {
  const page = await boardApi.inboundBoard({
    pageSize: PACKING_LIST_BOARD_LOOKUP_SIZE,
    search: result.number,
  });
  const row = page.rows.find((entry) => entry.expectedReceiptId === result.expectedReceiptId);
  return row === undefined ? 0 : packageCountTotal(row.packageCounts);
}

function PackingListUploadChrome(props: {
  api: PurchasingPackingListApi;
  boardApi: PurchasingReadApi;
  suppliers: readonly SelectOption<string>[];
  onImported: () => void;
}) {
  const t = useMessages();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [imported, setImported] = useState<{
    result: PackingListCommitResult;
    packageCount: number;
  } | null>(null);
  return (
    <>
      <Button onClick={() => setUploadOpen(true)}>{t('purchasing.packingListUpload.open')}</Button>
      {imported ? (
        <InlineAlert
          tone="success"
          title={t('purchasing.packingListUpload.imported', {
            number: imported.result.number,
            packages: imported.packageCount,
          })}
        />
      ) : null}
      {uploadOpen ? (
        <PackingListUpload
          api={props.api}
          suppliers={props.suppliers}
          open={uploadOpen}
          onClose={() => setUploadOpen(false)}
          onImported={(result) => {
            void packageCountFromBoard(props.boardApi, result).then((packageCount) => {
              setImported({ result, packageCount });
              props.onImported();
            });
          }}
        />
      ) : null}
    </>
  );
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
  onOpenRow,
  onGateIn,
  onPrintLabels,
  onOpenGatePass,
}: InboundBoardProps) {
  const t = useMessages();
  const { tabKey, tab, filters, applyFilters, selectTab, state, loadMore, retry, suppliers } =
    useInboundBoardControls(api);

  return (
    <>
      {packingListApi ? (
        <PackingListUploadChrome
          api={packingListApi}
          boardApi={api}
          suppliers={suppliers}
          onImported={retry}
        />
      ) : null}
      <InboundSummaryTiles api={api} />
      <PlanTableCard
        label={t('purchasing.title')}
        toolbar={
          <InboundBoardToolbar
            tabKey={tabKey}
            tab={tab}
            filters={filters}
            suppliers={suppliers}
            onSelectTab={selectTab}
            onChangeFilters={applyFilters}
          />
        }
        footer={<InboundFooter state={state} onLoadMore={loadMore} />}
      >
        <InboundResults
          state={state}
          isFiltered={hasInboundFilter(filters)}
          emptyTitleKey={tab.emptyTitleKey}
          onOpenRow={onOpenRow}
          onGateIn={onGateIn}
          onPrintLabels={onPrintLabels}
          onOpenGatePass={onOpenGatePass}
          onClearFilters={() => {
            applyFilters(noInboundFilters);
          }}
          onRetry={retry}
        />
      </PlanTableCard>
    </>
  );
}
