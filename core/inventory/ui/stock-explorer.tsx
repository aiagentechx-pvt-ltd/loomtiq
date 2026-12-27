import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  inventoryReadLimits,
  type StockLine,
  type StockQuery,
  type StockStateLabel,
} from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  MainAside,
  PlanTableCard,
  quantityText,
  usePagedLoad,
  useLoaded,
  type PagedState,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { lineTitle } from './line-title';
import type { MoveAction } from './move-action';
import { StockMoves } from './stock-moves';
import type { StateLabels } from './state-chip';
import type { StockLabelPrintAction } from './stock-label-print-job';
import { StockHeaderActions } from './stock-header-actions';
import {
  hasStockFilter,
  noStockFilters,
  StockFilters,
  type StockFilterValues,
} from './stock-filters';
import { StockLinePanel } from './stock-line-panel';
import { StockTable } from './stock-table';
import { useKnownLocations } from './use-known-locations';
import { useMoveStock, type StockMoveApis, type StockMover } from './use-move-stock';
import type { PlaceFinder } from './use-place-search';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.stock' }];

/** How long typing in the search field must pause before stock is asked for. */
const STOCK_SEARCH_DEBOUNCE_MS = 300;

/** What the host gives to move stock from the page. */
export interface StockMoveSetup extends StockMoveApis {
  /** Finds the places stock may be moved to, one page at a time. */
  findPlaces: PlaceFinder;
}

export interface StockExplorerProps {
  api: InventoryReadApi;
  /** Seeds the State filter once. A key with no state label is ignored. */
  initialStateKey?: string;
  /** Shows an Allocate button under the table that opens the allocation board. */
  onOpenAllocation?: () => void;
  /** Lets the person move the chosen stock; without it Move is off and says what access it needs. */
  move?: StockMoveSetup;
  /** The host's print and reprint buttons for the chosen line's handling unit and place. Without it none show. */
  printAction?: StockLabelPrintAction;
}

function stockQuery(filters: StockFilterValues, pageToken: string | undefined): StockQuery {
  const search = filters.search.trim();
  return {
    pageSize: inventoryReadLimits.pageSizeDefault,
    ...(search === '' ? {} : { search }),
    ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

interface StockResultsProps {
  state: PagedState<StockLine>;
  labels: StateLabels;
  isFiltered: boolean;
  selectedStockKeyId: string | null;
  onOpen: (stockKeyId: string) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}

function StockResults({
  state,
  labels,
  isFiltered,
  selectedStockKeyId,
  onOpen,
  onClearFilters,
  onRetry,
}: StockResultsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length === 0 && isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="inventory.empty"
        actionKey="list.clearFilters"
        onAction={onClearFilters}
      />
    );
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.empty.nothingYet" />;
  }
  return (
    <StockTable
      rows={state.rows}
      labels={labels}
      selectedStockKeyId={selectedStockKeyId}
      onOpen={onOpen}
    />
  );
}

function stockFooter(state: PagedState<StockLine>, onLoadMore: () => void): ReactNode {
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

function captionKey(lineCount: number, hasMore: boolean) {
  if (hasMore) return 'inventory.stock.linesShownMore';
  return lineCount === 1 ? 'inventory.stock.linesShown.one' : 'inventory.stock.linesShown';
}

/** How many lines are on screen; nothing until there is a line to count. */
function stockCaption(state: PagedState<StockLine>, t: ReturnType<typeof useMessages>): ReactNode {
  if (state.kind !== 'ready' || state.rows.length === 0) {
    return null;
  }
  const key = captionKey(state.rows.length, state.nextPageToken !== null);
  return <span>{t(key, { count: state.rows.length })}</span>;
}

interface AvailabilityFootnoteProps {
  state: PagedState<StockLine>;
  selectedStockKeyId: string | null;
  onOpenAllocation: (() => void) | undefined;
}

/** What can be promised from the chosen line, read from the row already on screen. */
function AvailabilityFootnote({
  state,
  selectedStockKeyId,
  onOpenAllocation,
}: AvailabilityFootnoteProps) {
  const t = useMessages();
  const chosen =
    state.kind === 'ready'
      ? state.rows.find((line) => line.stockKeyId === selectedStockKeyId)
      : undefined;
  const note =
    chosen === undefined
      ? t('inventory.stock.atp.hint')
      : t('inventory.stock.atp', {
          code: lineTitle(chosen),
          quantity: quantityText(chosen.availableToPromise),
        });
  return (
    <div className="lq-page-actions">
      <p className="lq-section-note">{note}</p>
      {onOpenAllocation === undefined ? null : (
        <Button onClick={onOpenAllocation}>{t('inventory.stock.allocate')}</Button>
      )}
    </div>
  );
}

interface StockExplorerBodyProps {
  api: InventoryReadApi;
  states: readonly StockStateLabel[];
  initialStateKey: string | undefined;
  onOpenAllocation: (() => void) | undefined;
  move: StockMoveSetup | undefined;
  printAction: StockLabelPrintAction | undefined;
}

function seedFilters(
  states: readonly StockStateLabel[],
  initialStateKey: string | undefined,
): StockFilterValues {
  const isKnownState = states.some((label) => label.key === initialStateKey);
  return isKnownState && initialStateKey !== undefined
    ? { ...noStockFilters, stateKey: initialStateKey }
    : noStockFilters;
}

/** The search text once typing has paused; the other filters need no wait. */
function useSettledSearch(search: string): string {
  const [settled, setSettled] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(search);
    }, STOCK_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [search]);
  return settled;
}

/** The filters as sent: the search text once typing has paused, the other values as they are. */
function useSentFilters(filters: StockFilterValues): StockFilterValues {
  const settledSearch = useSettledSearch(filters.search);
  const { locationId, status, stateKey } = filters;
  // Keyed on the values, so typing in the search field alone does not change what is sent.
  return useMemo(
    () => ({ search: settledSearch, locationId, status, stateKey }),
    [settledSearch, locationId, status, stateKey],
  );
}

/** The pages of stock for the filters, read again whenever the values sent change. */
function useStockPages(api: InventoryReadApi, filters: StockFilterValues) {
  const sentFilters = useSentFilters(filters);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.stock(stockQuery(sentFilters, pageToken)),
    [api, sentFilters],
  );
  return usePagedLoad(fetchPage);
}

function useStateLabels(states: readonly StockStateLabel[]): StateLabels {
  return useMemo(() => new Map(states.map((label) => [label.key, label])), [states]);
}

interface StockListCardProps extends Omit<StockResultsProps, 'state' | 'onRetry'> {
  pages: ReturnType<typeof useStockPages>;
}

/** The table of stock lines with its count and Load more. */
function StockListCard({ pages: { state, loadMore, retry }, ...results }: StockListCardProps) {
  const t = useMessages();
  return (
    <PlanTableCard
      label={t('inventory.title')}
      toolbar={stockCaption(state, t)}
      footer={stockFooter(state, loadMore)}
    >
      <StockResults state={state} onRetry={retry} {...results} />
    </PlanTableCard>
  );
}

/** The Move action of the line card; none for a person who may not move stock. */
function moveActionOf(mover: StockMover, move: StockMoveSetup | undefined): MoveAction | undefined {
  return move && { isUnanswered: mover.held !== null, onStart: mover.start };
}

/** The chosen line and the moves of its stock. After a move or a refusal the stock is read again. */
function useChosenStock(move: StockMoveSetup | undefined, readPagesAgain: () => void) {
  const [openStockKeyId, setOpenStockKeyId] = useState<string | null>(null);
  const [cardReads, setCardReads] = useState(0);
  const readAgain = () => {
    setCardReads((count) => count + 1);
    readPagesAgain();
  };
  const mover = useMoveStock({
    apis: move,
    onMoved: (stockKeyId) => {
      setOpenStockKeyId(stockKeyId);
      readAgain();
    },
    onRefused: readAgain,
  });
  return { openStockKeyId, setOpenStockKeyId, cardReads, mover };
}

function StockExplorerBody({
  api,
  states,
  initialStateKey,
  onOpenAllocation,
  move,
  printAction,
}: StockExplorerBodyProps) {
  const [filters, setFilters] = useState<StockFilterValues>(() =>
    seedFilters(states, initialStateKey),
  );
  const pages = useStockPages(api, filters);
  const { state, retry } = pages;
  const { openStockKeyId, setOpenStockKeyId, cardReads, mover } = useChosenStock(move, retry);
  const locations = useKnownLocations(state);
  const labels = useStateLabels(states);

  return (
    <>
      <StockFilters values={filters} locations={locations} states={states} onChange={setFilters} />
      {move ? <StockMoves mover={mover} findPlaces={move.findPlaces} /> : null}
      <MainAside
        main={
          <>
            <StockListCard
              pages={pages}
              labels={labels}
              isFiltered={hasStockFilter(filters)}
              selectedStockKeyId={openStockKeyId}
              onOpen={setOpenStockKeyId}
              onClearFilters={() => {
                setFilters(noStockFilters);
              }}
            />
            <AvailabilityFootnote
              state={state}
              selectedStockKeyId={openStockKeyId}
              onOpenAllocation={onOpenAllocation}
            />
          </>
        }
        aside={
          <StockLinePanel
            // A new key reads the line again, also when it stays the chosen one.
            key={cardReads}
            api={api}
            stockKeyId={openStockKeyId}
            labels={labels}
            move={moveActionOf(mover, move)}
            printAction={printAction}
          />
        }
      />
    </>
  );
}

function StockExplorerContent({
  api,
  initialStateKey,
  onOpenAllocation,
  move,
  printAction,
}: StockExplorerProps) {
  const loadStateLabels = useCallback(() => api.stockStateLabels(), [api]);
  const stateLabels = useLoaded(loadStateLabels);

  if (stateLabels.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" />;
  }
  if (stateLabels.kind === 'loading') {
    return <LoadingState />;
  }
  return (
    <StockExplorerBody
      api={api}
      states={stateLabels.value.states}
      initialStateKey={initialStateKey}
      onOpenAllocation={onOpenAllocation}
      move={move}
      printAction={printAction}
    />
  );
}

/** Find stock lines, open one for its detail and history, and move its stock. */
export function StockExplorer(props: StockExplorerProps) {
  const t = useMessages();
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.inventory.stock"
      subtitle={t('inventory.subtitle')}
      actions={<StockHeaderActions />}
    >
      <StockExplorerContent {...props} />
    </PageFrame>
  );
}
