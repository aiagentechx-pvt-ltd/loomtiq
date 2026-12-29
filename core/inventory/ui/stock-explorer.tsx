import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { type StockLine, type StockStateLabel } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  MainAside,
  PlanTableCard,
  quantityText,
  useLoaded,
  type PagedState,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { lineTitle } from './line-title';
import type { StateLabels } from './state-chip';
import type { StockLabelPrintAction } from './stock-label-print-job';
import { StockHeaderActions } from './stock-header-actions';
import type { SavedStockViewsSetup } from './saved-stock-views';
import {
  hasStockFilter,
  noStockFilters,
  StockFilters,
  type StockFilterValues,
} from './stock-filters';
import { StockLinePanel } from './stock-line-panel';
import { StockGroupCard } from './stock-group-card';
import { StockTable } from './stock-table';
import { useKnownLocations, type KnownLocation } from './use-known-locations';
import { useHoldReasons } from './use-hold-reasons';
import type { PlaceFinder } from './use-place-search';
import { ReturnNotices } from './return-notices';
import { useReturnFromProduction, type ReturnApis } from './use-return-from-production';
import { useStockChange } from './use-stock-change';
import type { StockChangeApis } from './stock-change-commands';
import { StockChangeDialogs } from './stock-change-dialogs';
import type { MoveWarning } from './move-stock-dialog';
import type { StockLineActionSetup } from './stock-line-offers';
import { useSentFilters, useStockPages } from './stock-pages';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.stock' }];

/** Changes stock, and sends a return again that got no answer on the movements page. */
type StockAndReturnApis = StockChangeApis & ReturnApis;

/** What the host gives to change stock from the page, and what the person may do with it. */
export interface StockChangeSetup
  extends
    StockAndReturnApis,
    Pick<StockLineActionSetup, 'canMove' | 'canChangeStatus' | 'onOpenInspection'> {
  /** Finds the places stock may be moved to, one page at a time. */
  findPlaces: PlaceFinder;
  /**
   * The warning to show before this line is moved. Absent, or a result of undefined, leaves the
   * move dialog as it is. The host builds the text; this page does not interpret it.
   */
  moveWarning?: (stockKeyId: string) => Promise<MoveWarning | undefined>;
}

/** What the filters start on; the person can change them afterwards. */
interface InitialFilters {
  /** Seeds the State filter once. A key with no state label is ignored. */
  initialStateKey?: string;
  /** Seeds the search field once. */
  initialSearch?: string;
  /** Seeds the Location filter once. */
  initialLocation?: KnownLocation;
}

export interface StockExplorerProps extends InitialFilters {
  api: InventoryReadApi;
  /** Shows an Allocate button under the table that opens the allocation board. */
  onOpenAllocation?: () => void;
  /** Lets the person move, hold and release the chosen stock; without it those actions are off. */
  changes?: StockChangeSetup;
  /** The host's print and reprint buttons for the chosen line's handling unit and place. Without it none show. */
  printAction?: StockLabelPrintAction;
  /** The person's saved views. Without them the views menu is not drawn. */
  savedViews?: SavedStockViewsSetup;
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

interface StockExplorerBodyProps extends StockExplorerProps {
  states: readonly StockStateLabel[];
  /** Tells the header which filters are on screen, so Save view stores the current ones. */
  onFiltersShown: (filters: StockFilterValues) => void;
  /** Written on every render so choosing a view can put those filters back. */
  applyFiltersRef: { current: (filters: StockFilterValues) => void };
}

function seedFilters(
  states: readonly StockStateLabel[],
  { initialStateKey, initialSearch, initialLocation }: InitialFilters,
): StockFilterValues {
  const knownState = states.find((label) => label.key === initialStateKey);
  return {
    ...noStockFilters,
    search: initialSearch ?? '',
    locationId: initialLocation?.id ?? '',
    stateKey: knownState?.key ?? '',
  };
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

/** The actions of the line card; none while the app gives no way to change stock. */
function actionSetupOf(
  { changer, returner }: Pick<ReturnType<typeof useChosenStock>, 'changer' | 'returner'>,
  changes: StockChangeSetup | undefined,
): StockLineActionSetup | undefined {
  return (
    changes && {
      canMove: changes.canMove,
      canChangeStatus: changes.canChangeStatus,
      onOpenInspection: changes.onOpenInspection,
      isUnanswered: changer.unanswered !== null || returner.unanswered !== null,
      onOpen: changer.open,
    }
  );
}

/** The chosen line and the changes of its stock. After a change or a refusal the stock is read again. */
function useChosenStock(changes: StockChangeSetup | undefined, readPagesAgain: () => void) {
  const [openStockKeyId, setOpenStockKeyId] = useState<string | null>(null);
  const [cardReads, setCardReads] = useState(0);
  const readAgain = () => {
    setCardReads((count) => count + 1);
    readPagesAgain();
  };
  const changer = useStockChange({
    apis: changes,
    onChanged: (stockKeyId) => {
      setOpenStockKeyId(stockKeyId);
      readAgain();
    },
    onRefused: readAgain,
  });
  // A return kept by the movements page can be of the same stock: it is settled before a change here.
  const returner = useReturnFromProduction(changes, readAgain);
  return { openStockKeyId, setOpenStockKeyId, cardReads, changer, returner };
}

function StockMain({
  api,
  filters,
  stockReads,
  pages,
  labels,
  openStockKeyId,
  onOpen,
  onClearFilters,
  onOpenAllocation,
}: {
  api: InventoryReadApi;
  filters: StockFilterValues;
  /** Grows after each change of stock, so that the groups are read again too. */
  stockReads: number;
  pages: ReturnType<typeof useStockPages>;
  labels: StateLabels;
  openStockKeyId: string | null;
  onOpen: (stockKeyId: string) => void;
  onClearFilters: () => void;
  onOpenAllocation: (() => void) | undefined;
}) {
  return (
    <>
      {filters.groupBy === 'none' ? (
        <StockListCard
          pages={pages}
          labels={labels}
          isFiltered={hasStockFilter(filters)}
          selectedStockKeyId={openStockKeyId}
          onOpen={onOpen}
          onClearFilters={onClearFilters}
        />
      ) : (
        <StockGroupCard
          api={api}
          filters={filters}
          groupBy={filters.groupBy}
          stockReads={stockReads}
          labels={labels}
          selectedStockKeyId={openStockKeyId}
          isFiltered={hasStockFilter(filters)}
          onOpenLine={onOpen}
          onClearFilters={onClearFilters}
        />
      )}
      <AvailabilityFootnote
        state={pages.state}
        selectedStockKeyId={openStockKeyId}
        onOpenAllocation={onOpenAllocation}
      />
    </>
  );
}

function StockExplorerBody({
  api,
  states,
  onOpenAllocation,
  changes,
  printAction,
  onFiltersShown,
  applyFiltersRef,
  ...initial
}: StockExplorerBodyProps) {
  const [filters, setFilters] = useState<StockFilterValues>(() => seedFilters(states, initial));
  applyFiltersRef.current = setFilters;
  useEffect(() => {
    onFiltersShown(filters);
  }, [filters, onFiltersShown]);
  const sentFilters = useSentFilters(filters);
  const pages = useStockPages(api, sentFilters);
  const { state, retry } = pages;
  const chosen = useChosenStock(changes, retry);
  const holdReasons = useHoldReasons(api);
  const locations = useKnownLocations(state, initial.initialLocation);
  const labels = useStateLabels(states);

  return (
    <>
      <StockFilters values={filters} locations={locations} states={states} onChange={setFilters} />
      {changes ? (
        <StockChangeDialogs changes={changes} changer={chosen.changer} holdReasons={holdReasons} />
      ) : null}
      <ReturnNotices returner={chosen.returner} />
      <MainAside
        main={
          <StockMain
            api={api}
            filters={sentFilters}
            stockReads={chosen.cardReads}
            pages={pages}
            labels={labels}
            openStockKeyId={chosen.openStockKeyId}
            onOpen={chosen.setOpenStockKeyId}
            onClearFilters={() => setFilters(noStockFilters)}
            onOpenAllocation={onOpenAllocation}
          />
        }
        aside={
          <StockLinePanel
            // A new key reads the line again, also when it stays the chosen one.
            key={chosen.cardReads}
            api={api}
            stockKeyId={chosen.openStockKeyId}
            labels={labels}
            setup={actionSetupOf(chosen, changes)}
            reasonWords={holdReasons.wordsOf}
            printAction={printAction}
          />
        }
      />
    </>
  );
}

function StockExplorerContent(
  props: StockExplorerProps & Pick<StockExplorerBodyProps, 'onFiltersShown' | 'applyFiltersRef'>,
) {
  const { api } = props;
  const loadStateLabels = useCallback(() => api.stockStateLabels(), [api]);
  const stateLabels = useLoaded(loadStateLabels);

  if (stateLabels.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" />;
  }
  if (stateLabels.kind === 'loading') {
    return <LoadingState />;
  }
  return <StockExplorerBody {...props} states={stateLabels.value.states} />;
}

/** Find stock lines, open one for its detail and history, and move, hold or release its stock. */
export function StockExplorer(props: StockExplorerProps) {
  const t = useMessages();
  const [filters, setFilters] = useState<StockFilterValues>(noStockFilters);
  const applyFiltersRef = useRef<(filters: StockFilterValues) => void>(() => undefined);
  const showFilters = useCallback((shown: StockFilterValues) => {
    setFilters(shown);
  }, []);
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.inventory.stock"
      subtitle={t('inventory.subtitle')}
      actions={
        <StockHeaderActions
          api={props.api}
          savedViews={props.savedViews}
          filters={filters}
          onApply={(next) => {
            applyFiltersRef.current(next);
          }}
        />
      }
    >
      <StockExplorerContent
        {...props}
        onFiltersShown={showFilters}
        applyFiltersRef={applyFiltersRef}
      />
    </PageFrame>
  );
}
