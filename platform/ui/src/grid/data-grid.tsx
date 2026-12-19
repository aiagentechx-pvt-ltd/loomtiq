import { AgGridReact, type AgGridReactProps } from 'ag-grid-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { GetRowIdParams, SortModelItem } from 'ag-grid-community';
import { fillLastColumn } from './fill-last-column';
import { RowDetailContext, useRowDetail } from './data-grid-detail';
import { useGridRowPresentation } from './data-grid-rows';
import { useBranchClock, useMessages, useUiKit } from '../provider/use-ui';
import { lqGridTheme, gridBodyLayout, gridPageSizes, type GridPageSize } from '../theme/grid';
import { dataGridSelection } from './data-grid-selection';
import { densityMetrics } from '../theme/themes';
import { lqColumnTypes } from './column-types';
import { registerGridModules } from './register';
import { createInfiniteDatasource, pageRequest, type ServerRowAdapter } from './server-row-adapter';
import { IconChevronLeft, IconChevronRight } from '../shell/glyphs';

registerGridModules();

export interface DataGridPaging {
  page: number;
  pageSize: GridPageSize;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: GridPageSize) => void;
  entityLabel?: string;
}

interface DataGridBaseProps<T> extends Omit<AgGridReactProps<T>, 'rowData' | 'theme'> {
  rows?: T[];
  server?: ServerRowAdapter<T>;
  page?: number;
  onPageChange?: (page: number) => void;
  sortModel?: SortModelItem[];
  filterModel?: Record<string, unknown> | null;
  showSelection?: boolean;
  /** One server page, already sorted and filtered. The grid does not fetch. */
  paging?: DataGridPaging;
  busy?: boolean;
  onSortModelChange?: (model: SortModelItem[]) => void;
  onFilterModelChange?: (model: Record<string, unknown> | null) => void;
  onSelectedChange?: (rows: T[]) => void;
  /** One row pinned to the bottom, drawn on the inset fill as a totals line. */
  totalsRow?: T;
  /** The data row with this id is filled with the primary-soft colour. It is not a selection. */
  highlightRowId?: string;
}

interface RowDetailProps<T> {
  /** Draws what sits under a row. Gives every row a toggle that opens it, one or many at a time. */
  renderRowDetail: (row: T) => ReactNode;
  /** Rows need ids so an open row stays open and keeps its selection. */
  getRowId: (params: GetRowIdParams<T>) => string;
  /** Names a row in its toggle and its detail, such as its code. */
  rowLabel?: (row: T) => string;
  /** Height in pixels of an open detail row; four body rows when left out. */
  detailHeight?: number;
}

interface NoRowDetailProps {
  renderRowDetail?: undefined;
  rowLabel?: undefined;
  detailHeight?: undefined;
}

export type DataGridProps<T> = DataGridBaseProps<T> & (RowDetailProps<T> | NoRowDetailProps);

/** A reload shorter than this shows nothing, so a fast sort or page step does not flash. */
const BUSY_DELAY_MS = 200;

/** True once `busy` has stayed on for `BUSY_DELAY_MS`. */
function useDelayedBusy(busy: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!busy) {
      setShown(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), BUSY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [busy]);
  return busy && shown;
}

function isPageSize(value: number): value is GridPageSize {
  return gridPageSizes.some((size) => size === value);
}

export function DataGrid<T>({
  rows,
  server,
  page = 1,
  onPageChange,
  sortModel = [],
  filterModel = null,
  showSelection = true,
  paging,
  busy = false,
  onSortModelChange,
  onFilterModelChange,
  onSelectedChange,
  columnDefs,
  defaultColDef,
  rowHeight: rowHeightProp,
  headerHeight: headerHeightProp,
  totalsRow,
  highlightRowId,
  renderRowDetail,
  rowLabel,
  detailHeight: detailHeightProp,
  ...rest
}: DataGridProps<T>) {
  const {
    rowClassRules: rowClassRulesProp,
    getRowClass: getRowClassProp,
    pinnedBottomRowData: pinnedBottomRowDataProp,
    ...gridRest
  } = rest;
  const { timeZone } = useBranchClock();
  const t = useMessages();
  const { colorScheme, density } = useUiKit();
  const metrics = densityMetrics[density];
  const rowHeight = rowHeightProp ?? metrics.gridRowHeight;
  const headerHeight = headerHeightProp ?? metrics.gridHeaderHeight;
  // Geometry goes through the theme, never past it: the theme sets the cell line-height from it.
  const gridTheme = useMemo(
    () => lqGridTheme(colorScheme, density, { rowHeight, headerHeight }),
    [colorScheme, density, rowHeight, headerHeight],
  );
  const showBusy = useDelayedBusy(busy);
  const [pageRows, setPageRows] = useState<T[]>(rows ?? []);
  const [total, setTotal] = useState(rows?.length ?? 0);
  const [failed, setFailed] = useState(false);
  const requestKey =
    server?.mode === 'page'
      ? JSON.stringify({ page, pageSize: server.pageSize, sortModel, filterModel })
      : '';
  const [seenKey, setSeenKey] = useState(requestKey);
  if (requestKey !== seenKey) {
    setSeenKey(requestKey);
    setFailed(false);
  }

  useEffect(() => {
    if (!server || server.mode !== 'page') {
      return;
    }
    let cancelled = false;
    server
      .load(pageRequest(page, server.pageSize, sortModel, filterModel))
      .then((result) => {
        if (!cancelled) {
          setPageRows(result.rows);
          setTotal(result.total);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [server, page, sortModel, filterModel]);

  const datasource = useMemo(
    () => (server?.mode === 'infinite' ? createInfiniteDatasource(server.load) : undefined),
    [server],
  );

  const resolvedRows = server?.mode === 'page' ? pageRows : (rows ?? []);
  const pagerPage = paging?.page ?? page;
  const pagerSize = paging?.pageSize ?? server?.pageSize ?? resolvedRows.length;
  const pagerTotal = paging?.total ?? total;
  const from = pagerTotal === 0 ? 0 : (pagerPage - 1) * (pagerSize || 1) + 1;
  const to = Math.min(pagerPage * (pagerSize || 0), pagerTotal);
  const showPager = Boolean(paging) || server?.mode === 'page';
  const serverOrdered = Boolean(paging) || server?.mode === 'page';
  const range =
    paging?.entityLabel !== undefined
      ? t('list.footer', { from, to, total: pagerTotal, entity: paging.entityLabel })
      : t('grid.range', { from, to, total: pagerTotal });
  const sizes = paging?.onPageSizeChange
    ? gridPageSizes
    : [paging?.pageSize ?? server?.pageSize ?? 25];

  const resolvedColumnDefs = useMemo(() => {
    const filled = fillLastColumn(columnDefs);
    return filled ? [...filled] : filled;
  }, [columnDefs]);

  const { rowClassRules, getRowClass } = useGridRowPresentation({
    highlightRowId,
    rowClassRulesProp,
    getRowClassProp,
    totalsPinned: totalsRow !== undefined,
  });

  const pinnedBottomRowData = totalsRow !== undefined ? [totalsRow] : pinnedBottomRowDataProp;

  const infinite = server?.mode === 'infinite';
  const detail = useRowDetail<T>({
    rows: resolvedRows,
    columnDefs: resolvedColumnDefs,
    renderRowDetail,
    serverMode: server?.mode,
    getRowId: gridRest.getRowId,
    rowLabel,
    getRowHeight: gridRest.getRowHeight,
    detailHeight: detailHeightProp,
    rowHeight,
  });
  const selection = dataGridSelection(showSelection);
  const body = gridBodyLayout({
    rowCount: resolvedRows.length + detail.openRowSpan,
    rowHeight,
    headerHeight,
    infinite,
  });

  return (
    <div
      className="lq-grid"
      style={infinite ? { height: '100%', minHeight: 240 } : undefined}
      aria-busy={busy}
    >
      <span className="lq-sr-only" role="status">
        {showBusy ? t('grid.loading') : ''}
      </span>
      {failed ? <p role="alert">{t('grid.error')}</p> : null}
      <RowDetailContext.Provider value={detail.api}>
        <AgGridReact<T>
          theme={gridTheme}
          columnTypes={lqColumnTypes(timeZone)}
          columnDefs={detail.columnDefs}
          rowClassRules={rowClassRules}
          getRowClass={getRowClass}
          pinnedBottomRowData={pinnedBottomRowData}
          defaultColDef={{
            ...defaultColDef,
            ...(serverOrdered ? { comparator: () => 0 } : {}),
          }}
          rowData={server?.mode === 'infinite' ? undefined : detail.rowData}
          rowModelType={server?.mode === 'infinite' ? 'infinite' : 'clientSide'}
          datasource={datasource}
          loading={showBusy}
          // As many skeleton rows as rows shown, so the grid keeps its height while it reloads.
          loadingRows={{ rowCount: Math.max(resolvedRows.length, 1) }}
          rowHeight={rowHeight}
          headerHeight={headerHeight}
          domLayout={body.domLayout}
          {...(body.domLayout === 'normal' ? { containerStyle: { height: body.height } } : {})}
          animateRows
          suppressCellFocus={false}
          {...selection}
          {...gridRest}
          {...detail.gridProps}
          onSortChanged={(event) => {
            if (!onSortModelChange) {
              return;
            }
            const model = event.api
              .getColumnState()
              .filter((column) => column.sort === 'asc' || column.sort === 'desc')
              .sort((left, right) => (left.sortIndex ?? 0) - (right.sortIndex ?? 0))
              .flatMap((column) =>
                column.colId ? [{ colId: column.colId, sort: column.sort as 'asc' | 'desc' }] : [],
              );
            onSortModelChange(model);
          }}
          onFilterChanged={(event) => {
            onFilterModelChange?.(event.api.getFilterModel());
          }}
          onSelectionChanged={(event) => {
            onSelectedChange?.(event.api.getSelectedRows());
          }}
        />
      </RowDetailContext.Provider>
      {showPager ? (
        <div className="lq-grid-pager">
          <span className="lq-grid-pager-range">{range}</span>
          <label className="lq-grid-pager-size">
            {t('grid.pageSize')}
            <select
              aria-label={t('grid.pageSize')}
              value={paging?.pageSize ?? server?.pageSize ?? pagerSize}
              disabled={!paging?.onPageSizeChange}
              onChange={(event) => {
                const size = Number(event.target.value);
                if (isPageSize(size)) {
                  paging?.onPageSizeChange?.(size);
                }
              }}
            >
              {sizes.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="lq-grid-pager-step"
            aria-label={t('grid.previous')}
            disabled={pagerPage <= 1}
            onClick={() =>
              paging ? paging.onPageChange(pagerPage - 1) : onPageChange?.(pagerPage - 1)
            }
          >
            <IconChevronLeft />
          </button>
          <button
            type="button"
            className="lq-grid-pager-step"
            aria-label={t('grid.next')}
            disabled={to >= pagerTotal}
            onClick={() =>
              paging ? paging.onPageChange(pagerPage + 1) : onPageChange?.(pagerPage + 1)
            }
          >
            <IconChevronRight />
          </button>
        </div>
      ) : null}
    </div>
  );
}
