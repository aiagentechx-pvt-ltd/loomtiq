import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  ColDef,
  ColGroupDef,
  GetRowIdParams,
  IsFullWidthRowParams,
  RowHeightParams,
  SuppressKeyboardEventParams,
} from 'ag-grid-community';
import type { CustomCellRendererProps } from 'ag-grid-react';
import { translate } from '../i18n/translate';
import { useMessages } from '../provider/use-ui';
import { IconChevronRight } from '../shell/glyphs';

/** A detail row is as tall as this many body rows unless the grid is given `detailHeight`. */
const detailRowSpan = 4;

const expandColumnWidth = 48;
const detailIdSuffix = ':detail';
const detailMark = Symbol('lq-detail-row');

/** True for the copy of a row that the grid draws as its detail. Callers' row callbacks see it. */
export function isDetailRow(row: unknown): boolean {
  return typeof row === 'object' && row !== null && detailMark in row;
}

interface RowDetailApi {
  isOpen: (row: unknown) => boolean;
  toggle: (row: unknown) => void;
  /** Takes a row or its detail copy. */
  renderDetail: (row: unknown) => ReactNode;
  /** Takes a row or its detail copy. */
  labelOf: (row: unknown) => string | undefined;
}

export const RowDetailContext = createContext<RowDetailApi | null>(null);

function isFilled(content: ReactNode): boolean {
  return content !== null && content !== undefined && content !== false && content !== '';
}

function isToggleKey(event: KeyboardEvent): boolean {
  return event.key === 'Enter' || event.key === ' ';
}

function useToggleKeys(cell: Pick<CustomCellRendererProps, 'data' | 'node' | 'eGridCell'>) {
  const detail = useContext(RowDetailContext);
  const { eGridCell } = cell;
  useEffect(() => {
    if (!detail || cell.data === undefined || cell.node.rowPinned) {
      return;
    }
    // The grid focuses the cell, not the button, so the cell answers the keys the button would.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target === eGridCell && isToggleKey(event)) {
        event.preventDefault();
        detail.toggle(cell.data);
      }
    };
    eGridCell.addEventListener('keydown', onKeyDown);
    return () => eGridCell.removeEventListener('keydown', onKeyDown);
  }, [detail, cell.data, cell.node, eGridCell]);
}

function RowToggle(cell: Pick<CustomCellRendererProps, 'data' | 'node' | 'eGridCell'>) {
  const t = useMessages();
  const detail = useContext(RowDetailContext);
  useToggleKeys(cell);
  if (!detail || cell.data === undefined || cell.node.rowPinned) {
    return null;
  }
  const label = detail.labelOf(cell.data);
  const open = detail.isOpen(cell.data);
  return (
    <button
      type="button"
      className="lq-grid-row-toggle"
      aria-expanded={open}
      aria-controls={open ? `lq-detail-${cell.node.id}${detailIdSuffix}` : undefined}
      aria-label={
        label === undefined ? t('grid.rowDetailsGeneric') : t('grid.rowDetails', { row: label })
      }
      onClick={() => detail.toggle(cell.data)}
    >
      <IconChevronRight />
    </button>
  );
}

/** The header says what the column is to a screen reader and draws nothing in the narrow column. */
function ToggleHeader() {
  const t = useMessages();
  return <span className="lq-sr-only">{t('grid.expandColumn')}</span>;
}

function RowDetail(cell: Pick<CustomCellRendererProps, 'data' | 'node'>) {
  const t = useMessages();
  const detail = useContext(RowDetailContext);
  const content = detail ? detail.renderDetail(cell.data) : null;
  const label = detail ? detail.labelOf(cell.data) : undefined;
  return (
    <div
      className="lq-grid-row-detail"
      id={`lq-detail-${cell.node.id}`}
      role="region"
      aria-label={
        label === undefined ? t('grid.rowDetailsGeneric') : t('grid.rowDetails', { row: label })
      }
    >
      {isFilled(content) ? (
        content
      ) : (
        <p className="lq-grid-row-detail-empty">{t('grid.detailEmpty')}</p>
      )}
    </div>
  );
}

type Column<T> = ColDef<T> | ColGroupDef<T>;

interface DetailLayout<T> {
  /** The rows, each open one followed by its detail copy. */
  rowData: T[];
  /** Each row and each detail copy, to the row it stands for. */
  rowOf: Map<unknown, T>;
  openCount: number;
}

/** One copy per row, kept while the row object is, so an open detail is not drawn again. */
function detailCopy<T>(row: T & object, copies: WeakMap<object, T>): T {
  const kept = copies.get(row);
  if (kept) {
    return kept;
  }
  const copy = Object.assign({}, row, { [detailMark]: true });
  copies.set(row, copy);
  return copy;
}

function detailLayout<T>(
  rows: T[],
  open: ReadonlySet<unknown>,
  copies: WeakMap<object, T>,
): DetailLayout<T> {
  const rowOf = new Map<unknown, T>();
  let openCount = 0;
  const rowData = rows.flatMap((row) => {
    rowOf.set(row, row);
    if (!open.has(row) || typeof row !== 'object' || row === null) {
      return [row];
    }
    const copy = detailCopy(row, copies);
    rowOf.set(copy, row);
    openCount += 1;
    return [row, copy];
  });
  return { rowData, rowOf, openCount };
}

function isToggleKeyEvent(params: SuppressKeyboardEventParams): boolean {
  return isToggleKey(params.event);
}

function withToggleColumn<T>(columns: Column<T>[] | null | undefined) {
  if (!columns) {
    return columns;
  }
  const toggleColumn: ColDef<T> = {
    colId: 'lq-expand',
    headerName: translate('grid.expandColumn'),
    width: expandColumnWidth,
    minWidth: expandColumnWidth,
    maxWidth: expandColumnWidth,
    pinned: 'left',
    lockPosition: 'left',
    suppressMovable: true,
    sortable: false,
    filter: false,
    resizable: false,
    suppressHeaderMenuButton: true,
    suppressKeyboardEvent: isToggleKeyEvent,
    headerComponent: ToggleHeader,
    cellClass: 'lq-grid-toggle-cell',
    cellRenderer: RowToggle,
  };
  return [toggleColumn, ...columns];
}

interface RowDetailInput<T> {
  rows: T[];
  columnDefs: Column<T>[] | null | undefined;
  /** Draws the detail under a row. Without it, or without `getRowId`, the grid has no expandable rows. */
  renderRowDetail: ((row: T) => ReactNode) | undefined;
  /** Rows are expandable in a client-side grid and a paged one, not an infinite one. */
  serverMode: 'page' | 'infinite' | undefined;
  getRowId: ((params: GetRowIdParams<T>) => string) | undefined;
  /** Names a row in its toggle and its detail. */
  rowLabel: ((row: T) => string) | undefined;
  /** The caller's own row height, used for every row that is not a detail. */
  getRowHeight: ((params: RowHeightParams<T>) => number | undefined | null) | undefined;
  /** Pixels; four body rows when left out. */
  detailHeight: number | undefined;
  rowHeight: number;
}

/** The open rows, with the ones that left `rows` dropped. */
function useOpenRows(rows: unknown[]) {
  const [open, setOpen] = useState<ReadonlySet<unknown>>(new Set());
  const toggle = useCallback((row: unknown) => {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(row)) {
        next.add(row);
      }
      return next;
    });
  }, []);
  useEffect(() => {
    setOpen((current) => {
      const present = new Set(rows);
      const kept = new Set([...current].filter((row) => present.has(row)));
      return kept.size === current.size ? current : kept;
    });
  }, [rows]);
  return { open, toggle };
}

/**
 * Expandable rows on AG Grid Community: an open row gets a copy of itself right under it, which
 * the grid draws full width through `isFullWidthRow`. Which rows are open is kept by row object,
 * so a row replaced by new data closes by itself. With no `renderRowDetail` the grid's own rows
 * and columns come back unchanged.
 */
export function useRowDetail<T>(input: RowDetailInput<T>) {
  const { rows, columnDefs, getRowId, rowLabel, rowHeight } = input;
  const renderRowDetail = input.serverMode === 'infinite' ? undefined : input.renderRowDetail;
  const detailHeight = input.detailHeight ?? detailRowSpan * rowHeight;
  const { open, toggle } = useOpenRows(rows);
  const copies = useRef(new WeakMap<object, T>());

  const layout = useMemo(() => detailLayout(rows, open, copies.current), [rows, open]);
  const columns = useMemo(() => withToggleColumn(columnDefs), [columnDefs]);

  // The grid keeps the callbacks it was first given, so they read what is current from here.
  const latest = useRef({ layout, detailHeight, getRowId, getRowHeight: input.getRowHeight });
  latest.current = { layout, detailHeight, getRowId, getRowHeight: input.getRowHeight };

  const api = useMemo<RowDetailApi | null>(() => {
    if (!renderRowDetail || !getRowId) {
      return null;
    }
    return {
      isOpen: (row) => open.has(row),
      toggle,
      renderDetail: (row) => {
        const parent = layout.rowOf.get(row);
        return parent === undefined ? null : renderRowDetail(parent);
      },
      labelOf: (row) => {
        const parent = layout.rowOf.get(row);
        return parent === undefined || !rowLabel ? undefined : rowLabel(parent);
      },
    };
  }, [open, toggle, layout, renderRowDetail, getRowId, rowLabel]);

  const gridProps = useMemo(
    () => ({
      // The detail copy has its row's fields, so the caller's id for it is the row's id.
      getRowId: (params: GetRowIdParams<T>) => {
        const rowId = latest.current.getRowId?.(params) ?? '';
        return isDetailRow(params.data) ? `${rowId}${detailIdSuffix}` : rowId;
      },
      isFullWidthRow: (params: IsFullWidthRowParams<T>) => isDetailRow(params.rowNode.data),
      fullWidthCellRenderer: RowDetail,
      getRowHeight: (params: RowHeightParams<T>) =>
        isDetailRow(params.data)
          ? latest.current.detailHeight
          : latest.current.getRowHeight?.(params),
    }),
    [],
  );

  if (!api) {
    return { api, rowData: rows, columnDefs, openRowSpan: 0, gridProps: {} };
  }
  return {
    api,
    rowData: layout.rowData,
    columnDefs: columns,
    // What the open detail rows add to the body, counted in body rows.
    openRowSpan: (layout.openCount * detailHeight) / rowHeight,
    gridProps,
  };
}
