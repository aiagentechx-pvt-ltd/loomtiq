import { Button, Dropdown } from 'antd';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ColDef, GridApi } from 'ag-grid-community';
import {
  BulkActionBar,
  ColumnChooser,
  FilterBar,
  PageHeader,
  StatusTabs,
  type ColumnVisibilityApi,
} from '../components/list';
import { ConfirmDialog, WhereUsedDialog, type WhereUsedItem } from '../components/dialogs';
import { Stack } from '../components/patterns';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { DataGrid } from '../grid/data-grid';
import { HiddenHeader } from '../grid/hidden-header';
import type { MessageKey } from '../i18n/en';
import { canEditRow, type ScreenActions } from '../patterns/actions';
import {
  canReplaceInPlace,
  columnId,
  initialListQuery,
  initialSortFrom,
  LIST_SEARCH_DEBOUNCE_MS,
  listBody,
  listQueryReducer,
  sameFilters,
  sortFromModel,
  textFilters,
  toListRequest,
  type ListQueryState,
  type ListRequest,
  type ListResponse,
} from '../patterns/list-query';
import { useMessages } from '../provider/use-ui';
import { IconMore } from '../shell/glyphs';

export interface ListRowMenuItem<T> {
  key: string;
  label: string;
  onClick: (row: T) => void;
}

/** What happens before the deactivate or reactivate confirm. */
export interface StatusChangePlan<T> {
  /** Rows the confirm applies. Ignored when `blockedMessage` is set. */
  rows: T[];
  whereUsed?: readonly WhereUsedItem[];
  /** Skip the confirm and show this banner. Where used opens when `whereUsed` is set. */
  blockedMessage?: string;
  /** Sentence placed before the standard confirm body. */
  notice?: string;
}

export interface ListPageProps<T extends { id: string }> {
  titleKey: MessageKey;
  entityKey: MessageKey;
  recordKey: MessageKey;
  scopeNote?: string;
  showHeader?: boolean;
  columns: ColDef<T>[];
  actions: ScreenActions;
  load: (request: ListRequest) => Promise<ListResponse<T>>;
  codeOf: (row: T) => string;
  /** The row's name, so a confirm names the record ("Deactivate branch Riverside plant (RIV)"). */
  nameOf?: (row: T) => string;
  reloadToken?: number;
  /**
   * A saved row to show without a refetch. When `token` changes the page swaps the row with the
   * same id in place, only if that is safe: the row is on the loaded page, no search, column or
   * screen filter is set, and the sorted column's value is unchanged. Otherwise it refetches like
   * `reloadToken`. Totals, tab counts and the selection are not touched. A save that changes the
   * row's status, or anything in `requestKey`, must bump `reloadToken` instead.
   */
  replaceRow?: { row: T; token: number };
  /**
   * Refetch when this changes even if the query does not.
   * The branch list passes the chosen company.
   */
  requestKey?: string;
  /** Screen filters, shown after search. Put their values in `requestKey` so a change refetches. */
  filters?: ReactNode;
  /** A screen filter is set: offers Clear filters and the filtered empty state. */
  filtersActive?: boolean;
  /** Clear filters also resets the screen filters. */
  onClearFilters?: () => void;
  /** Search hint. Defaults to code and name. */
  searchPlaceholderKey?: MessageKey;
  /** Checkbox column. Defaults to on. */
  showSelection?: boolean;
  /**
   * Offer New on an empty Active tab only when both tab counts are zero.
   * An empty Active tab that still has inactive rows keeps the title and hides New.
   */
  strictEmptyFirst?: boolean;
  /** Extra row-menu entries, after Deactivate or Reactivate and before Where used. */
  rowMenuItems?: (row: T) => readonly ListRowMenuItem<T>[];
  /**
   * Row-menu Where used, and the empty slot on the confirm.
   * Branch turns this off. Users, roles, and companies leave it on.
   */
  showWhereUsed?: boolean;
  /**
   * Replaces the default where-used lookup before deactivate or reactivate.
   * A blocked message skips the confirm.
   */
  prepareStatusChange?: (
    rows: T[],
    mode: 'deactivate' | 'reactivate',
  ) => Promise<StatusChangePlan<T>>;
  onCreate?: () => void;
  onEdit?: (row: T) => void;
  onDeactivate?: (rows: T[]) => Promise<void>;
  onReactivate?: (rows: T[]) => Promise<void>;
  /** The product fills this. An empty result still shows the slot. */
  whereUsed?: (rows: T[]) => Promise<readonly WhereUsedItem[]> | readonly WhereUsedItem[];
}

interface RowMenuContext<T extends { id: string }> {
  showEdit: boolean;
  showDeactivate: boolean;
  showReactivate: boolean;
  showWhere: boolean;
  rowMenuItems?: (row: T) => readonly ListRowMenuItem<T>[];
  onEdit: (row: T) => void;
  /** `trigger` is the row's menu button, which gets focus back when the dialog closes. */
  onDeactivate: (row: T, trigger: HTMLElement | null) => void;
  onReactivate: (row: T, trigger: HTMLElement | null) => void;
  onWhere: (row: T, trigger: HTMLElement | null) => void;
}

function rowMenuItems<T extends { id: string }>(options: {
  row: T;
  context: RowMenuContext<T>;
  menuButton: HTMLButtonElement | null;
  t: ReturnType<typeof useMessages>;
}) {
  const { row, context, menuButton, t } = options;
  const extras = context.rowMenuItems?.(row) ?? [];
  return [
    context.showDeactivate
      ? {
          key: 'deactivate',
          label: t('list.bulk.deactivate'),
          onClick: () => context.onDeactivate(row, menuButton),
        }
      : null,
    context.showReactivate
      ? {
          key: 'reactivate',
          label: t('list.bulk.reactivate'),
          onClick: () => context.onReactivate(row, menuButton),
        }
      : null,
    ...extras.map((item) => ({
      key: item.key,
      label: item.label,
      onClick: () => item.onClick(row),
    })),
    context.showWhere
      ? {
          key: 'where',
          label: t('list.whereUsed'),
          onClick: () => context.onWhere(row, menuButton),
        }
      : null,
  ].filter((item) => item !== null);
}

function RowActions<T extends { id: string }>({
  data: row,
  context,
}: {
  data?: T;
  context: RowMenuContext<T>;
}) {
  const t = useMessages();
  const menuButton = useRef<HTMLButtonElement>(null);
  if (!row) {
    return null;
  }
  const items = rowMenuItems({ row, context, menuButton: menuButton.current, t });
  return (
    <div className="lq-row-actions">
      {context.showEdit ? (
        <Button type="link" size="small" onClick={() => context.onEdit(row)}>
          {t('list.edit')}
        </Button>
      ) : null}
      {/* A menu with nothing in it is not offered. */}
      {items.length > 0 ? (
        <Dropdown menu={{ items }} trigger={['click']}>
          <Button
            ref={menuButton}
            type="text"
            size="small"
            icon={<IconMore />}
            aria-label={t('list.rowMenu')}
          />
        </Dropdown>
      ) : null}
    </div>
  );
}

function failureMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return fallback;
}

function confirmStatusBody(reactivating: boolean, oneRow: boolean): MessageKey {
  if (reactivating) {
    return oneRow ? 'list.reactivate.bodyOne' : 'list.reactivate.body';
  }
  return oneRow ? 'list.deactivate.bodyOne' : 'list.deactivate.body';
}

function confirmTitleKey(
  reactivating: boolean,
  oneRow: boolean,
  named: boolean,
): MessageKey {
  if (!oneRow) {
    return reactivating ? 'list.bulk.reactivateTitle' : 'list.bulk.deactivateTitle';
  }
  if (reactivating) {
    return named ? 'list.reactivate.titleNamed' : 'list.reactivate.titleOne';
  }
  return named ? 'list.deactivate.titleNamed' : 'list.deactivate.titleOne';
}

export function ListPage<T extends { id: string }>({
  titleKey,
  entityKey,
  recordKey,
  scopeNote,
  showHeader = true,
  columns,
  actions,
  load,
  codeOf,
  nameOf,
  reloadToken = 0,
  replaceRow,
  requestKey = '',
  filters,
  filtersActive = false,
  onClearFilters,
  searchPlaceholderKey,
  showSelection = true,
  strictEmptyFirst = false,
  rowMenuItems,
  showWhereUsed = true,
  prepareStatusChange,
  onCreate,
  onEdit,
  onDeactivate,
  onReactivate,
  whereUsed,
}: ListPageProps<T>) {
  const t = useMessages();
  const [query, setQuery] = useState<ListQueryState>(() =>
    initialListQuery(initialSortFrom(columns)),
  );
  const [searchText, setSearchText] = useState('');
  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  // Null until a read answers, and after a failed one, so the tabs never show an unknown count as 0.
  const [counts, setCounts] = useState<{ active: number; inactive: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [hidden, setHidden] = useState<readonly string[]>([]);
  const [selected, setSelected] = useState<T[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [confirm, setConfirm] = useState<{
    mode: 'deactivate' | 'reactivate';
    rows: T[];
    whereUsed: WhereUsedItem[];
    notice?: string;
  } | null>(null);
  const [whereOpen, setWhereOpen] = useState<WhereUsedItem[] | null>(null);
  // The row menu closes before its dialog opens, so the dialog cannot return focus to it by itself.
  const returnFocus = useRef<HTMLElement | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const whereRef = useRef(whereUsed);
  whereRef.current = whereUsed;
  const prepareRef = useRef(prepareStatusChange);
  prepareRef.current = prepareStatusChange;
  const gridApi = useRef<GridApi<T> | null>(null);
  const [seenRequestKey, setSeenRequestKey] = useState(requestKey);
  if (seenRequestKey !== requestKey) {
    // Set during render, so the refetch for the new key already asks for page 1.
    setSeenRequestKey(requestKey);
    if (query.page !== 1) {
      setQuery((current) => listQueryReducer(current, { type: 'page', page: 1 }));
    }
  }

  const [seenReplaceToken, setSeenReplaceToken] = useState(replaceRow?.token);
  const [replaceRefetches, setReplaceRefetches] = useState(0);
  const filtered =
    filtersActive || searchText.trim().length > 0 || Object.keys(query.columnFilters).length > 0;
  if (replaceRow && replaceRow.token !== seenReplaceToken) {
    // Decided during render, like the request key above, so a refetch starts in the same pass.
    setSeenReplaceToken(replaceRow.token);
    const sortedColumn = columns.find((column) => columnId(column) === query.sortField);
    const replaceable =
      loaded &&
      !loading &&
      !error &&
      canReplaceInPlace({
        rows,
        replacement: replaceRow.row,
        // The loaded query's search lags the box by the debounce, so both are checked.
        filtered: filtered || query.search !== '',
        sortField: typeof sortedColumn?.field === 'string' ? sortedColumn.field : undefined,
      });
    if (replaceable) {
      const swap = (row: T) => (row.id === replaceRow.row.id ? replaceRow.row : row);
      setRows((current) => current.map(swap));
      setSelected((current) => current.map(swap));
    } else {
      setReplaceRefetches((count) => count + 1);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    void Promise.resolve(loadRef.current(toListRequest(query)))
      .then((result) => {
        if (cancelled) {
          return;
        }
        setRows(result.rows);
        setTotal(result.total);
        setCounts({ active: result.activeCount, inactive: result.inactiveCount });
        setLoaded(true);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setCounts(null);
        setError(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, reloadToken, requestKey, replaceRefetches]);

  useEffect(() => {
    setSelected([]);
    gridApi.current?.deselectAll();
  }, [query.status]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery((current) => listQueryReducer(current, { type: 'search', search: searchText }));
    }, LIST_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  const resolvedBody = listBody({
    loading,
    loaded,
    error,
    total,
    filtered,
    status: query.status,
  });
  const body =
    strictEmptyFirst && resolvedBody === 'empty-first' && counts !== null && counts.active + counts.inactive > 0
      ? 'empty-inactive'
      : resolvedBody;
  const menu: RowMenuContext<T> = {
    showEdit: canEditRow(actions),
    showDeactivate: actions.deactivate && query.status === 'active',
    showReactivate: actions.deactivate && query.status === 'inactive',
    showWhere: showWhereUsed,
    rowMenuItems,
    onEdit: (row) => onEdit?.(row),
    onDeactivate: (row, trigger) => {
      returnFocus.current = trigger;
      void ask('deactivate', [row]);
    },
    onReactivate: (row, trigger) => {
      returnFocus.current = trigger;
      void ask('reactivate', [row]);
    },
    onWhere: (row, trigger) => {
      returnFocus.current = trigger;
      void showWhere([row]);
    },
  };
  const displayed: ColDef<T>[] = [
    ...columns.map((column) => {
      const id = columnId(column);
      return { ...column, hide: id.length > 0 ? hidden.includes(id) : column.hide };
    }),
    {
      colId: 'actions',
      headerName: t('list.rowMenu'),
      headerComponent: HiddenHeader,
      sortable: false,
      filter: false,
      pinned: 'right',
      width: 120,
      minWidth: 120,
      suppressHeaderMenuButton: true,
      cellRenderer: RowActions,
      cellRendererParams: undefined,
    },
  ];
  const chooser: ColumnVisibilityApi = {
    getColumns: () =>
      columns.flatMap((column) => {
        const id = columnId(column);
        if (id.length === 0) {
          return [];
        }
        return [{ colId: id, header: column.headerName ?? id, visible: !hidden.includes(id) }];
      }),
    setVisible: (colId, visible) => {
      setHidden((current) =>
        visible ? current.filter((item) => item !== colId) : [...current, colId],
      );
    },
  };

  function dispatch(action: Parameters<typeof listQueryReducer>[1]) {
    setQuery((current) => listQueryReducer(current, action));
  }

  function clearFilters() {
    setSearchText('');
    setQuery((current) => listQueryReducer(current, { type: 'clear' }));
    gridApi.current?.setFilterModel(null);
    onClearFilters?.();
  }

  async function usedFor(target: T[]): Promise<WhereUsedItem[]> {
    const items = (await whereRef.current?.(target)) ?? [];
    return items.map((item) => ({ key: item.key, label: item.label }));
  }

  function slot(items: readonly WhereUsedItem[]): WhereUsedItem[] {
    return items.length > 0 ? [...items] : [{ key: 'slot', label: t('form.whereUsed.empty') }];
  }

  async function ask(mode: 'deactivate' | 'reactivate', target: T[]) {
    setActionError(null);
    try {
      const prepare = prepareRef.current;
      if (prepare) {
        const plan = await prepare(target, mode);
        if (plan.blockedMessage) {
          setActionError(plan.blockedMessage);
          if (plan.whereUsed) {
            setWhereOpen(slot(plan.whereUsed));
          }
          return;
        }
        if (plan.rows.length === 0) {
          return;
        }
        setConfirm({
          mode,
          rows: plan.rows,
          whereUsed: plan.whereUsed ? slot(plan.whereUsed) : [],
          notice: plan.notice,
        });
        return;
      }
      const lookedUp = whereRef.current ? await usedFor(target) : undefined;
      setConfirm({
        mode,
        rows: target,
        whereUsed: showWhereUsed || lookedUp !== undefined ? slot(lookedUp ?? []) : [],
      });
    } catch (caught) {
      setActionError(failureMessage(caught, t('list.actionFailed')));
    }
  }

  async function showWhere(target: T[]) {
    setActionError(null);
    try {
      setWhereOpen(await usedFor(target));
    } catch (caught) {
      setActionError(failureMessage(caught, t('list.actionFailed')));
    }
  }

  async function confirmAction() {
    if (!confirm) {
      return;
    }
    setActionError(null);
    setActing(true);
    try {
      if (confirm.mode === 'deactivate') {
        await onDeactivate?.(confirm.rows);
      } else {
        await onReactivate?.(confirm.rows);
      }
      setSelected([]);
      gridApi.current?.deselectAll();
      setConfirm(null);
    } catch (caught) {
      setActionError(failureMessage(caught, t('list.actionFailed')));
      setConfirm(null);
    } finally {
      setActing(false);
    }
  }

  const only = confirm && confirm.rows.length === 1 ? confirm.rows[0] : undefined;
  const reactivating = confirm?.mode === 'reactivate';
  const statusBody = confirmStatusBody(reactivating, Boolean(only));
  const confirmBody = [confirm?.notice ?? '', t(statusBody)]
    .filter((line) => line.length > 0)
    .join(' ');
  const confirmTitle = confirmTitleKey(reactivating, Boolean(only), Boolean(nameOf));

  function restoreFocus() {
    const trigger = returnFocus.current;
    returnFocus.current = null;
    if (trigger?.isConnected) {
      trigger.focus();
    }
  }

  return (
    <Stack as="section" aria-busy={loading || undefined} aria-label={t(titleKey)}>
      {showHeader ? (
        <PageHeader
          titleKey={titleKey}
          scopeNote={scopeNote}
          primaryKey={actions.create ? 'page.primary' : undefined}
          primaryVars={{ entity: t(recordKey) }}
          onPrimary={onCreate}
        />
      ) : scopeNote ? (
        <p>{scopeNote}</p>
      ) : null}
      <div className="lq-list-card">
        <StatusTabs
          aria-label={t(titleKey)}
          active={query.status}
          activeCount={counts?.active ?? null}
          inactiveCount={counts?.inactive ?? null}
          onChange={(status) => dispatch({ type: 'status', status })}
        />
        {/* With no rows at all there is nothing to filter. */}
        {body === 'empty-first' ? null : (
          <div className="lq-list-toolbar">
            <FilterBar
              value={searchText}
              placeholderKey={searchPlaceholderKey}
              showClear={filtered}
              onSearch={setSearchText}
              onClear={clearFilters}
            >
              {filters}
            </FilterBar>
            <ColumnChooser api={chooser} />
          </div>
        )}
        {actionError ? <p role="alert">{actionError}</p> : null}
        <BulkActionBar
          count={selected.length}
          inactive={query.status === 'inactive'}
          showDeactivate={actions.deactivate}
          showExport={false}
          onDeactivate={() => {
            void ask(query.status === 'inactive' ? 'reactivate' : 'deactivate', selected);
          }}
          onClear={() => {
            setSelected([]);
            gridApi.current?.deselectAll();
          }}
        />
        {body === 'loading' ? <LoadingState variant="table" /> : null}
        {body === 'error' ? (
          <ErrorState
            titleVars={{ Entity: t(titleKey) }}
            onRetry={() => dispatch({ type: 'page', page: query.page })}
          />
        ) : null}
        {body === 'empty-first' ? (
          <EmptyState
            kind="nothing-yet"
            titleKey="list.empty.title"
            titleVars={{ entity: t(entityKey) }}
            // The header already offers New; the empty state repeats it only when there is no header.
            actionKey={actions.create && !showHeader ? 'list.empty.action' : undefined}
            actionVars={{ entity: t(recordKey) }}
            onAction={onCreate}
          />
        ) : null}
        {body === 'empty-inactive' ? (
          <EmptyState
            kind="nothing-yet"
            titleKey="list.empty.title"
            titleVars={{ entity: t(entityKey) }}
          />
        ) : null}
        {body === 'empty-filtered' ? (
          <EmptyState
            kind="no-match"
            titleKey="list.empty.filtered"
            titleVars={{ entity: t(entityKey) }}
            actionKey="list.clearFilters"
            onAction={clearFilters}
          />
        ) : null}
        {body === 'rows' ? (
          <div className="lq-list-grid">
            <DataGrid<T>
              columnDefs={displayed}
              rows={rows}
              context={menu}
              busy={loading && loaded}
              showSelection={showSelection}
              getRowId={(params) => params.data.id}
              paging={{
                page: query.page,
                pageSize: query.pageSize,
                total,
                entityLabel: t(entityKey),
                onPageChange: (page) => dispatch({ type: 'page', page }),
                onPageSizeChange: (pageSize) => dispatch({ type: 'pageSize', pageSize }),
              }}
              onGridReady={(event) => {
                gridApi.current = event.api;
              }}
              onSortModelChange={(model) => {
                const next = sortFromModel(model, {
                  field: query.sortField,
                  direction: query.sortDirection,
                });
                if (next.field === query.sortField && next.direction === query.sortDirection) {
                  return;
                }
                dispatch({ type: 'sort', field: next.field, direction: next.direction });
              }}
              onFilterModelChange={(model) => {
                const next = textFilters(model);
                if (sameFilters(next, query.columnFilters)) {
                  return;
                }
                dispatch({ type: 'filters', columnFilters: next });
              }}
              onSelectedChange={setSelected}
            />
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        titleKey={confirmTitle}
        titleVars={
          only
            ? { entity: t(recordKey), code: codeOf(only), name: nameOf?.(only) ?? '' }
            : undefined
        }
        body={confirmBody}
        whereUsed={confirm?.whereUsed}
        danger={!reactivating}
        confirmKey={reactivating ? 'list.bulk.reactivate' : 'list.bulk.deactivate'}
        busy={acting}
        onConfirm={() => {
          void confirmAction();
        }}
        onCancel={() => setConfirm(null)}
        afterClose={restoreFocus}
      />
      <WhereUsedDialog
        open={whereOpen !== null}
        rows={whereOpen ?? []}
        onClose={() => setWhereOpen(null)}
        afterClose={restoreFocus}
      />
    </Stack>
  );
}

export type { ListRequest, ListResponse };
