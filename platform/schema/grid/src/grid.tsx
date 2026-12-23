import type { GridQuery } from '@loomtiq/schema-core'
import { Checkbox, Input, type InputRef } from 'antd'
import { flexRender, useTable } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import { CellContent } from './cells.js'
import { ACTIONS_POINTER, trailingActionsColumn, type ColumnModel } from './columns.js'
import { cx } from './cx.js'
import { bulkNeedsConfirm } from './confirm-guard.js'
import { BulkConfirmDialog, HelpDialog } from './dialog.js'
import { HostText } from './host-text.js'
import { columnHelper, gridFeatures, type GridRow } from './features.js'
import { cachedSortValue, plainText, presentCell, rawValue, sortValue, type PresentOptions } from './format.js'
import { hostRowCount } from './host-count.js'
import { commandFor, isTypingTarget } from './keyboard.js'
import { useLookupText } from './lookup.js'
import { PaintTd, PaintTh, PaintUl } from './paint.js'
import { cachedRowText, compareRows, matchesText, rowHaystack, toGridQuery } from './query.js'
import { planSavedView, viewQueryFrom } from './views.js'
import { readRowId, rowKeyErrors } from './row-key.js'
import { RowActions } from './row-actions.js'
import { selectedIdsOf, selectionRecord } from './selection.js'
import type { BulkAction, SchemaGridProps, RowAction, RowResult } from './types.js'
import { validateGrid, type ValidatedGrid } from './validate.js'
import { shouldVirtualize } from './virtualize.js'
import { SchemaButton } from './antd-button.js'
import { SchemaTheme } from './theme.js'
import { ViewSelect } from './view-select.js'

const ROW_HEIGHT = 36
const CARD_HEIGHT = 148
const EXPAND_COLUMN = 'lmtq-expand'
const DETAIL_ESTIMATE = 120

export function SchemaGrid(props: SchemaGridProps) {
  const virtualColumns = props.virtualColumns
  const displays = props.displays
  const validated = useMemo(
    () => validateGrid(props.dataSchema, props.layout, virtualColumns, displays),
    [props.dataSchema, props.layout, virtualColumns, displays],
  )
  const label = props.label ?? 'Grid'
  const keyErrors = useMemo(
    () => (validated.ok ? rowKeyErrors(validated.layout.rowKey, props.rows) : []),
    [validated, props.rows],
  )
  let messages: string[] | null = null
  if (!validated.ok) messages = validated.messages
  else if (keyErrors.length > 0) messages = keyErrors
  else if (props.error) messages = [props.error]
  return (
    <SchemaTheme mode={props.theme}>
      <div
        className={cx('lmtq-root', 'lmtq-grid')}
        data-theme={props.theme}
        aria-busy={props.loading ? true : undefined}
      >
        {messages ? (
          <ErrorState messages={messages} onRetry={props.onRetry} />
        ) : validated.ok ? (
          <GridView {...props} label={label} validated={validated} />
        ) : null}
      </div>
    </SchemaTheme>
  )
}

function GridView(props: SchemaGridProps & { label: string; validated: Extract<ValidatedGrid, { ok: true }> }) {
  const { validated } = props
  const detailOn = props.renderRowDetail !== undefined
  const wantActions = props.rowActions !== undefined
  const models = useMemo(() => {
    if (!wantActions) return validated.columns
    if (validated.columns.some((column) => column.pointer === ACTIONS_POINTER)) return validated.columns
    return [...validated.columns, trailingActionsColumn()]
  }, [validated.columns, wantActions])
  const mode = props.mode ?? 'client'
  const presentRef = useRef<PresentOptions>({})
  const sizingRef = useRef<(id: string, size: number, min: number, max: number) => void>(() => {})
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<InputRef>(null)
  const activateImpl = useRef<(rowIndex: number, column: number) => void>(() => {})
  activateImpl.current = (rowIndex, column) => {
    setActiveIndex(rowIndex)
    setColumnIndex(column)
  }
  const activate = useRef((rowIndex: number, column: number) => {
    activateImpl.current(rowIndex, column)
  }).current
  const [width, setWidth] = useState<number | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [columnIndex, setColumnIndex] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const [pendingBulk, setPendingBulk] = useState<PendingBulk | null>(null)
  const [lastBulk, setLastBulk] = useState<{ id: string; ids: string[] } | null>(null)
  const [pendingRow, setPendingRow] = useState<{ action: RowAction; rowId: string } | null>(null)
  const [actionsRowId, setActionsRowId] = useState<string | null>(null)
  const [columnsOpen, setColumnsOpen] = useState(false)
  const expandedControlled = props.expandedIds !== undefined
  const [internalExpanded, setInternalExpanded] = useState<readonly string[]>([])
  const expandedKey = (expandedControlled ? (props.expandedIds ?? []) : internalExpanded).join('\u0000')
  const expanded = useMemo(() => new Set(expandedKey.length === 0 ? [] : expandedKey.split('\u0000')), [expandedKey])
  const [pinned, setPinned] = useState<GridQuery | null>(null)
  const [viewMessages, setViewMessages] = useState<string[]>([])
  const [chosenView, setChosenView] = useState(props.activeViewId ?? '')
  const releasePin = () => setPinned(null)
  const lookupText = useLookupText(models, props.dataSources)
  // New on every render on purpose: MemoRow reads selection and column state from the table, not from its props.
  const present: PresentOptions = {
    locale: props.locale,
    toneFor: props.toneFor,
    resolveVirtual: props.resolveVirtual,
    lookupText,
  }
  presentRef.current = present
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>(() => hiddenVisibility(models))
  const hiddenKey = models
    .filter((model) => model.hidden)
    .map((model) => model.id)
    .join('|')
  useEffect(() => {
    setColumnVisibility(hiddenVisibility(models))
  }, [hiddenKey, models])
  const scrollingRef = useRef(false)
  const rowActionsRef = useRef(props.rowActions)
  rowActionsRef.current = props.rowActions
  const runRowActionRef = useRef<(action: RowAction, rowId: string) => void>(() => {})
  const openActionsRef = useRef<string | null>(null)
  openActionsRef.current = actionsRowId
  const cardsRef = useRef(false)
  const expandedRef = useRef<ReadonlySet<string>>(new Set())
  expandedRef.current = expanded
  const toggleExpandedRef = useRef<(id: string) => void>(() => {})
  toggleExpandedRef.current = (id: string) => {
    const current = expandedControlled ? [...(props.expandedIds ?? [])] : [...internalExpanded]
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    props.onExpandedChange?.(next)
    if (!expandedControlled) setInternalExpanded(next)
  }
  runRowActionRef.current = (action, rowId) => {
    if (action.disabled) return
    if (typeof action.confirm === 'string') {
      setPendingRow({ action, rowId })
      setActionsRowId(null)
      return
    }
    props.onRowAction?.({ id: action.id, rowId })
  }

  const searchMode = props.features?.search === undefined ? 'loaded' : props.features.search
  const searchModeRef = useRef(searchMode)
  searchModeRef.current = searchMode
  const renderersRef = useRef(props.cellRenderers)
  renderersRef.current = props.cellRenderers
  const textOfRef = useRef<(model: ColumnModel, row: GridRow) => string | undefined>(() => undefined)
  textOfRef.current = rendererText(props.cellRenderers, props.resolveVirtual)
  const haystackOf = useMemo(() => {
    const visible = new Set(models.filter((model) => columnVisibility[model.id] !== false).map((model) => model.id))
    const options = { locale: props.locale, toneFor: props.toneFor, resolveVirtual: props.resolveVirtual, lookupText }
    const textOf = rendererText(props.cellRenderers, props.resolveVirtual)
    return cachedRowText((row) => rowHaystack(row, models, options, visible, textOf))
  }, [models, columnVisibility, props.locale, props.toneFor, props.resolveVirtual, props.cellRenderers, lookupText])
  const haystackOfRef = useRef(haystackOf)
  haystackOfRef.current = haystackOf
  const globalFilterFn = useRef((row: { original: GridRow }, _columnId: string, value: unknown) => {
    if (searchModeRef.current === 'host') return true
    if (value == null || value === '') return true
    return matchesText(haystackOfRef.current(row.original), String(value))
  }).current

  const columns = useMemo(() => {
    // The search reads the whole row, so it runs on one column instead of once per column.
    const searchColumnId = models.find((model) => model.kind !== 'select' && model.kind !== 'actions')?.id
    const built = models.map((model) => {
        if (model.kind === 'select') {
          return columnHelper.display({
            id: model.id,
            size: model.width,
            minSize: 48,
            maxSize: 96,
            enableSorting: false,
            enableColumnFilter: false,
            enableGlobalFilter: false,
            header: ({ table }) => <SelectAllBox table={table} />,
            cell: ({ row }) => (
              <Checkbox
                tabIndex={-1}
                aria-label={`Select row ${row.id}`}
                checked={row.getIsSelected()}
                onChange={(event) => row.toggleSelected(event.target.checked)}
                onClick={(event) => event.stopPropagation()}
              />
            ),
          })
        }
        if (model.kind === 'actions') {
          return columnHelper.display({
            id: model.id,
            size: model.width,
            minSize: 60,
            maxSize: 480,
            enableSorting: false,
            enableColumnFilter: false,
            enableGlobalFilter: false,
            header: () => <span>{model.label}</span>,
            cell: ({ row }) => (
              <RowActions
                actions={rowActionsRef.current?.(row.original, row.id) ?? []}
                rowId={row.id}
                compact={cardsRef.current}
                opened={openActionsRef.current === row.id}
                onOpened={setActionsRowId}
                onRun={(action, id) => runRowActionRef.current(action, id)}
              />
            ),
          })
        }
        const min = 60
        const max = 480
        return columnHelper.accessor((row) => sortValue(row, model, presentRef.current.resolveVirtual), {
          id: model.id,
          size: model.width,
          minSize: min,
          maxSize: max,
          enableSorting: model.sortable,
          enableColumnFilter: model.filterable,
          enableGlobalFilter: model.id === searchColumnId,
          sortFn: (rowA, rowB) => {
            const left = textOfRef.current(model, rowA.original)
            const right = textOfRef.current(model, rowB.original)
            if (left !== undefined || right !== undefined) return compareRows(left ?? '', right ?? '')
            return compareRows(
              cachedSortValue(rowA.original, model, presentRef.current.resolveVirtual),
              cachedSortValue(rowB.original, model, presentRef.current.resolveVirtual),
            )
          },
          filterFn: (row, _columnId, value) => {
            if (value == null || value === '') return true
            const custom = textOfRef.current(model, row.original)
            const text = custom !== undefined ? custom : plainText(presentCell(row.original, model, presentRef.current))
            return matchesText(text, String(value))
          },
          header: ({ column }) => (
            <span className="lmtq-grid-header-label">
              {model.sortable ? (
                <SchemaButton
                  type="button"
                  className="lmtq-grid-sort"
                  onClick={(event) => {
                    releasePin()
                    column.getToggleSortingHandler()?.(event)
                  }}
                >
                  {model.label}
                  <SortMark sorted={column.getIsSorted()} />
                </SchemaButton>
              ) : (
                <span>{model.label}</span>
              )}
              <span
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label={`Resize ${model.label}`}
                aria-valuemin={min}
                aria-valuemax={max}
                aria-valuenow={column.getSize()}
                className="lmtq-grid-resize"
                onPointerDown={(event) => beginResize(event, model.id, column.getSize(), min, max, sizingRef)}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                  event.preventDefault()
                  event.stopPropagation()
                  const delta = event.key === 'ArrowRight' ? 8 : -8
                  sizingRef.current(model.id, column.getSize() + delta, min, max)
                }}
              />
            </span>
          ),
          cell: ({ row }) => {
            if (scrollingRef.current) {
              const custom = textOfRef.current(model, row.original)
              return (
                <span className="lmtq-grid-text">
                  {custom !== undefined ? custom : plainText(presentCell(row.original, model, presentRef.current))}
                </span>
              )
            }
            return renderModel(model, row.original, presentRef.current, renderersRef.current)
          },
        })
      })
    if (!detailOn) return built
    return [
      columnHelper.display({
        id: EXPAND_COLUMN,
        size: 44,
        minSize: 44,
        maxSize: 64,
        enableSorting: false,
        enableColumnFilter: false,
        enableGlobalFilter: false,
        header: () => <span className="lmtq-grid-sr">Expand</span>,
        cell: ({ row }) => (
          <ExpandButton rowId={row.id} open={expandedRef.current.has(row.id)} onToggle={() => toggleExpandedRef.current(row.id)} />
        ),
      }),
      ...built,
    ]
  }, [models, detailOn])

  const selectionControlled = props.selectedIds !== undefined
  const rowSelection = useMemo(
    () => (props.selectedIds ? selectionRecord(props.selectedIds) : undefined),
    [props.selectedIds],
  )
  const onSelection = useRef(props.onSelectionChange)
  onSelection.current = props.onSelectionChange

  const table = useTable({
    features: gridFeatures,
    columns,
    data: props.rows as GridRow[],
    getRowId: (row) => readRowId(validated.layout.rowKey ?? '', row),
    initialState: {
      sorting: initialSorting(validated.layout, models),
      columnPinning: { start: pinnedColumnIds(models, detailOn), end: [] },
      columnSizing: Object.fromEntries(models.map((model) => [model.id, model.width])),
      columnOrder: columnOrderOf(models, detailOn),
    },
    enableSortingRemoval: true,
    manualSorting: (props.mode ?? 'client') === 'server',
    manualFiltering: (props.mode ?? 'client') === 'server',
    autoResetAll: false,
    globalFilterFn,
    state: {
      columnVisibility,
      ...(selectionControlled ? { rowSelection } : {}),
      ...(detailOn ? { columnPinning: { start: pinnedColumnIds(models, true), end: [] } } : {}),
    },
    onColumnVisibilityChange: setColumnVisibility,
    ...(selectionControlled
      ? {
          onRowSelectionChange: (updater: typeof rowSelection | ((old: NonNullable<typeof rowSelection>) => NonNullable<typeof rowSelection>)) => {
            const previous = rowSelection ?? selectionRecord([])
            const next = typeof updater === 'function' ? updater(previous) : updater
            if (!next) return
            onSelection.current?.(selectedIdsOf(next))
          },
        }
      : {}),
  })
  const selectionKey = JSON.stringify(table.state.rowSelection ?? {})
  useEffect(() => {
    if (selectionControlled) return
    const selected = JSON.parse(selectionKey) as Record<string, boolean>
    onSelection.current?.(selectedIdsOf(selected))
  }, [selectionKey, selectionControlled, onSelection])
  const results = useMemo(() => new Map((props.rowResults ?? []).map((result) => [result.id, result])), [props.rowResults])
  const successKey = (props.rowResults ?? [])
    .filter((result) => result.ok)
    .map((result) => result.id)
    .join('\u0000')
  useEffect(() => {
    if (!successKey) return
    const successes = new Set(successKey.split('\u0000'))
    if (selectionControlled) {
      const current = props.selectedIds ?? []
      const next = current.filter((id) => !successes.has(id))
      if (next.length !== current.length) onSelection.current?.(next)
      return
    }
    table.setRowSelection((previous) => {
      const next = selectionRecord([])
      let changed = false
      for (const id of selectedIdsOf(previous)) {
        if (successes.has(id)) {
          changed = true
          continue
        }
        next[id] = true
      }
      return changed ? next : previous
    })
  }, [successKey, selectionControlled, props.selectedIds, table.setRowSelection])
  sizingRef.current = (id, size, min, max) => {
    const next = Math.min(max, Math.max(min, Math.round(size)))
    table.setColumnSizing((old) => ({ ...old, [id]: next }))
  }

  const rows = table.getRowModel().rows
  const cards = width !== null && width < 720
  cardsRef.current = cards
  const safeIndex = rows.length === 0 ? 0 : Math.min(activeIndex, rows.length - 1)
  const leafCount = Math.max(table.getVisibleLeafColumns().length, 1)
  const safeColumn = Math.min(columnIndex, leafCount - 1)

  useEffect(() => {
    const element = rootRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const root = rootRef.current
    if (!root || !root.contains(document.activeElement)) return
    if (searchRef.current?.input && document.activeElement === searchRef.current.input) return
    if (isTypingTarget(document.activeElement)) return
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-lmtq-row-actions], [data-lmtq-active="true"]')) return
    root.querySelector<HTMLElement>('[data-lmtq-active="true"]')?.focus()
  }, [safeIndex, safeColumn, cards])

  const onQuery = useRef(props.onQueryChange)
  onQuery.current = props.onQueryChange
  const liveQuery = toGridQuery(validated.layout, models, table.state.sorting, table.state.columnFilters, table.state.globalFilter)
  const querySignature = JSON.stringify(pinned ?? liveQuery)
  const emitQuery = (props.mode ?? 'client') === 'server' || searchMode === 'host'
  useEffect(() => {
    if (!emitQuery) return
    onQuery.current?.(JSON.parse(querySignature) as ReturnType<typeof toGridQuery>)
  }, [emitQuery, querySignature])

  function chooseView(id: string) {
    if (!id) {
      setChosenView('')
      releasePin()
      table.setSorting(initialSorting(validated.layout, models))
      table.setColumnFilters([])
      table.setGlobalFilter('')
      setViewMessages([])
      return
    }
    const view = (props.views ?? []).find((item) => item.id === id)
    if (!view) return
    const planned = planSavedView(mode, validated.layout, models, view)
    if (!planned.ok) {
      setViewMessages(planned.messages)
      return
    }
    const plan = planned.plan
    setChosenView(id)
    setViewMessages([])
    setPinned(mode === 'server' ? plan.query : null)
    table.setSorting(plan.sorting)
    table.setColumnFilters(plan.columnFilters)
    table.setGlobalFilter(plan.globalFilter)
    if (plan.columns) {
      table.setColumnOrder(orderWithRuntime(plan.columns.order, models, detailOn))
      const visibility: Record<string, boolean> = {}
      for (const columnId of plan.columns.order) visibility[columnId] = !plan.columns.hidden.includes(columnId)
      setColumnVisibility(visibility)
      table.setColumnSizing((previous) => ({ ...previous, ...plan.columns?.width }))
    }
    props.onViewSelect?.(view.id)
  }

  function saveView() {
    const current = pinned ?? liveQuery
    props.onSaveView?.({
      query: viewQueryFrom(current),
      columns: savedColumnState(validated.columns, table.state.columnOrder, table.state.columnVisibility, table.state.columnSizing, models),
    })
  }

  const selectedIds = table.getSelectedRowIds()
  const retryIds = bulkRetry(lastBulk, results)
  const failedOffer = retryOffer(props.bulkActions, lastBulk, retryIds.failed)
  const remainingOffer = retryOffer(props.bulkActions, lastBulk, retryIds.remaining)
  function runBulk(action: BulkAction, ids: string[], retry?: 'failed' | 'remaining') {
    if (action.disabled) return
    if (bulkNeedsConfirm(action)) {
      setPendingBulk({ action, ids, retry })
      return
    }
    if (!retry) setLastBulk({ id: action.id, ids })
    props.onAction?.(retry ? { id: action.id, ids, retry } : { id: action.id, ids })
  }
  const filteredEmpty = !props.loading && props.rows.length > 0 && rows.length === 0
  const noRows = !props.loading && props.rows.length === 0

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (pendingBulk || pendingRow || helpOpen) return
    const target = event.target
    if (target instanceof HTMLElement && target.closest('[data-lmtq-row-actions]')) return
    if (target instanceof HTMLElement && target.getAttribute('role') === 'separator') return
    if (isTypingTarget(target)) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      const filterId = target instanceof HTMLInputElement ? target.dataset.lmtqFilter : undefined
      if (filterId) {
        releasePin()
        table.setColumnFilters((previous) => previous.filter((filter) => filter.id !== filterId))
        return
      }
      releasePin()
      table.setGlobalFilter('')
      return
    }
    const command = commandFor(event.key, event)
    if (command.type === 'ignore') return
    if (command.type === 'search') {
      if (searchModeRef.current === false) return
      event.preventDefault()
      searchRef.current?.focus()
      return
    }
    if (command.type === 'help') {
      event.preventDefault()
      setHelpOpen(true)
      return
    }
    if (command.type === 'clear') {
      event.preventDefault()
      releasePin()
      table.setGlobalFilter('')
      table.setColumnFilters([])
      table.toggleAllRowsSelected(false)
      return
    }
    if (rows.length === 0) return
    if (command.type === 'open') {
      event.preventDefault()
      const row = rows[safeIndex]
      if (row) props.onRowOpen?.(row.original, row.id)
      return
    }
    if (command.type === 'toggle') {
      event.preventDefault()
      rows[safeIndex]?.toggleSelected()
      return
    }
    if (command.type === 'actions') {
      event.preventDefault()
      const row = rows[safeIndex]
      const actionsColumn = models.find((model) => model.kind === 'actions')
      const hidden = actionsColumn ? columnVisibility[actionsColumn.id] === false : true
      if (!row || hidden) return
      setActionsRowId(row.id)
      return
    }
    const activeRow = rows[safeIndex]
    if (detailOn && activeRow && command.type === 'move-col') {
      const open = expanded.has(activeRow.id)
      if ((command.delta > 0 && !open) || (command.delta < 0 && open)) {
        event.preventDefault()
        toggleExpandedRef.current(activeRow.id)
        return
      }
    }
    event.preventDefault()
    if (command.type === 'home') setActiveIndex(0)
    else if (command.type === 'end') setActiveIndex(rows.length - 1)
    else if (command.type === 'move') setActiveIndex((index) => clamp(index + command.delta, 0, rows.length - 1))
    else if (command.type === 'move-col' && !cards) setColumnIndex((index) => clamp(index + command.delta, 0, leafCount - 1))
  }

  function clearFilters() {
    releasePin()
    table.setGlobalFilter('')
    table.setColumnFilters([])
  }

  const searchValue = typeof table.state.globalFilter === 'string' ? table.state.globalFilter : ''
  const headerGroup = table.getHeaderGroups()[0]
  const visibleHeaders = headerGroup?.headers ?? []

  return (
    <div ref={rootRef} className="lmtq-grid-frame" onKeyDown={onKeyDown}>
      <div className="lmtq-grid-toolbar">
        {searchMode === false ? null : (
          <Input
            ref={searchRef}
            type="search"
            className="lmtq-grid-search"
            aria-label={searchMode === 'host' ? 'Search' : 'Search loaded rows'}
            value={searchValue}
            onChange={(event) => {
              releasePin()
              table.setGlobalFilter(event.target.value)
            }}
          />
        )}
        {mode === 'server' && props.features?.count !== false ? (
          <p className="lmtq-grid-notice" role="status" aria-label="Row count">
            {hostRowCount(props.total, props.totalIsEstimate)}
          </p>
        ) : null}
        {props.views && props.views.length > 0 ? (
          <span className="lmtq-grid-notice">
            Saved view
            <ViewSelect value={props.activeViewId ?? chosenView} views={props.views} onChange={chooseView} />
          </span>
        ) : null}
        {props.onSaveView ? (
          <SchemaButton type="button" className="lmtq-grid-button" onClick={saveView}>
            Save view
          </SchemaButton>
        ) : null}
        <SchemaButton type="button" className="lmtq-grid-button" onClick={() => setHelpOpen(true)}>
          Keyboard help
        </SchemaButton>
        <SchemaButton type="button" className="lmtq-grid-button" aria-expanded={columnsOpen} onClick={() => setColumnsOpen((open) => !open)}>
          Columns
        </SchemaButton>
        {selectedIds.length > 0 ? (
          <span className="lmtq-grid-notice" role="status">
            {selectionNotice(selectedIds.length, mode)}
          </span>
        ) : null}
        {selectedIds.length > 0
          ? resolvedBulk(props.bulkActions, selectedIds).map((action) => (
              <BulkActionButton key={action.id} action={action} onRun={() => runBulk(action, selectedIds)} />
            ))
          : null}
        {failedOffer ? (
          <SchemaButton type="button" className="lmtq-grid-button" onClick={() => runBulk(failedOffer, retryIds.failed, 'failed')}>
            Retry failed
          </SchemaButton>
        ) : null}
        {remainingOffer ? (
          <SchemaButton type="button" className="lmtq-grid-button" onClick={() => runBulk(remainingOffer, retryIds.remaining, 'remaining')}>
            Retry remaining
          </SchemaButton>
        ) : null}
      </div>
      {viewMessages.length > 0 ? (
        <ul className="lmtq-grid-warnings" role="alert">
          {viewMessages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
      {columnsOpen ? (
        <ColumnMenu
          columns={table
            .getAllLeafColumns()
            .filter((column) => column.id !== EXPAND_COLUMN)
            .map((column) => ({
            id: column.id,
            label: models.find((model) => model.id === column.id)?.label ?? column.id,
            visible: column.getIsVisible(),
          }))}
          onToggle={(id, visible) => table.getColumn(id)?.toggleVisibility(visible)}
          onMove={(id, delta) => moveColumn(table, id, delta)}
        />
      ) : null}
      {props.hasMore && mode !== 'server' ? (
        <p className="lmtq-grid-notice" role="status">
          Sorted and filtered within the {props.rows.length} loaded rows
        </p>
      ) : null}
      {validated.warnings.length > 0 ? (
        <ul className="lmtq-grid-warnings">
          {validated.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      <GridScroll
        rows={rows}
        scrollRef={scrollRef}
        cards={cards || props.loading === true}
        safeIndex={safeIndex}
        label={props.label}
        colCount={leafCount}
        scrollingRef={scrollingRef}
        measure={detailOn}
        expanded={expanded}
        head={
          <thead className="lmtq-grid-head">
            <tr aria-rowindex={1}>
              {visibleHeaders.map((header) => {
                const sorted = header.column.getIsSorted()
                const pinned = header.column.getIsPinned() === 'start'
                return (
                  <PaintTh
                    key={header.id}
                    scope="col"
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                    className={cx('lmtq-grid-header', pinned && 'lmtq-grid-pin')}
                    geometry={{ width: header.column.getSize(), left: pinned ? header.column.getStart('start') : undefined }}
                  >
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </PaintTh>
                )
              })}
            </tr>
            <tr aria-rowindex={2}>
              {visibleHeaders.map((header) => {
                const model = models.find((item) => item.id === header.column.id)
                const pinned = header.column.getIsPinned() === 'start'
                return (
                  <PaintTh
                    key={`${header.id}-filter`}
                    className={cx('lmtq-grid-filter', pinned && 'lmtq-grid-pin')}
                    geometry={{ left: pinned ? header.column.getStart('start') : undefined }}
                  >
                    {model?.filterable ? (
                      <Input
                        className="lmtq-grid-filter-input"
                        aria-label={`Filter ${model.label}`}
                        data-lmtq-filter={model.id}
                        value={filterText(table.state.columnFilters, model.id)}
                        onChange={(event) => {
                          releasePin()
                          setFilter(table, model.id, event.target.value)
                        }}
                      />
                    ) : null}
                  </PaintTh>
                )
              })}
            </tr>
          </thead>
        }
      >
        {(shownRows, paddingTop, paddingBottom, measureRef) => <>
        {props.loading ? (
          <div className="lmtq-grid-skeleton-list" aria-hidden="true">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="lmtq-grid-skeleton lmtq-grid-skeleton-row" />
            ))}
          </div>
        ) : cards ? (
          <CardList
            rows={shownRows}
            models={models}
            card={validated.layout.card}
            present={present}
            safeIndex={safeIndex}
            results={results}
            paddingTop={paddingTop}
            paddingBottom={paddingBottom}
            onOpen={props.onRowOpen}
            detailOn={detailOn}
            expanded={expanded}
            onToggle={(id) => toggleExpandedRef.current(id)}
            renderDetail={props.renderRowDetail}
            showActions={models.some((model) => model.kind === 'actions' && columnVisibility[model.id] !== false)}
            actionsRowId={actionsRowId}
            onActions={setActionsRowId}
            onRun={(action, id) => runRowActionRef.current(action, id)}
            rowActions={props.rowActions}
            cellRenderers={props.cellRenderers}
            measureRef={measureRef}
          />
        ) : detailOn ? (
          <>
            {paddingTop > 0 ? (
              <tbody aria-hidden="true">
                <tr className="lmtq-grid-spacer">
                  <PaintTd colSpan={leafCount} geometry={{ height: paddingTop }} />
                </tr>
              </tbody>
            ) : null}
            {noRows ? (
              <tbody>
                <tr>
                  <td colSpan={leafCount} className="lmtq-grid-empty">
                    {props.emptyMessage ?? 'No rows'}
                  </td>
                </tr>
              </tbody>
            ) : null}
            {filteredEmpty ? (
              <tbody>
                <tr>
                  <td colSpan={leafCount} className="lmtq-grid-empty">
                    No rows match filters{' '}
                    <SchemaButton type="button" className="lmtq-grid-button" onClick={clearFilters}>
                      Clear filters
                    </SchemaButton>
                  </td>
                </tr>
              </tbody>
            ) : null}
            {shownRows.map(({ row, index }, slot) => (
              <tbody key={slot} data-index={index} ref={measureRef} className="lmtq-grid-block">
                <MemoRow
                  row={row}
                  rowIndex={index}
                  safeIndex={safeIndex}
                  safeColumn={safeColumn}
                  failure={results.get(row.id)}
                  models={models}
                  present={present}
                  scrolling={scrollingRef.current}
                  onOpen={props.onRowOpen}
                  onActivate={activate}
                  open={expanded.has(row.id)}
                  detail={expanded.has(row.id) ? (props.renderRowDetail?.(row.original, row.id) ?? null) : null}
                  menuFor={actionsRowId === row.id}
                  actionStamp={actionStamp(props.rowActions, row.original, row.id)}
                />
              </tbody>
            ))}
            {paddingBottom > 0 ? (
              <tbody aria-hidden="true">
                <tr className="lmtq-grid-spacer">
                  <PaintTd colSpan={leafCount} geometry={{ height: paddingBottom }} />
                </tr>
              </tbody>
            ) : null}
          </>
        ) : (
            <tbody>
              {paddingTop > 0 ? (
                <tr aria-hidden="true" className="lmtq-grid-spacer">
                  <PaintTd colSpan={leafCount} geometry={{ height: paddingTop }} />
                </tr>
              ) : null}
              {noRows ? (
                <tr>
                  <td colSpan={leafCount} className="lmtq-grid-empty">
                    {props.emptyMessage ?? 'No rows'}
                  </td>
                </tr>
              ) : null}
              {filteredEmpty ? (
                <tr>
                  <td colSpan={leafCount} className="lmtq-grid-empty">
                    No rows match filters{' '}
                    <SchemaButton type="button" className="lmtq-grid-button" onClick={clearFilters}>
                      Clear filters
                    </SchemaButton>
                  </td>
                </tr>
              ) : null}
              {shownRows.map(({ row, index }, slot) => (
                <MemoRow
                  key={slot}
                  row={row}
                  rowIndex={index}
                  safeIndex={safeIndex}
                  safeColumn={safeColumn}
                  failure={results.get(row.id)}
                  models={models}
                  present={present}
                  scrolling={scrollingRef.current}
                  onOpen={props.onRowOpen}
                  onActivate={activate}
                  menuFor={actionsRowId === row.id}
                  actionStamp={actionStamp(props.rowActions, row.original, row.id)}
                />
              ))}
              {paddingBottom > 0 ? (
                <tr aria-hidden="true" className="lmtq-grid-spacer">
                  <PaintTd colSpan={leafCount} geometry={{ height: paddingBottom }} />
                </tr>
              ) : null}
            </tbody>
        )}
        {cards && noRows ? <p className="lmtq-grid-empty">{props.emptyMessage ?? 'No rows'}</p> : null}
        {cards && filteredEmpty ? (
          <p className="lmtq-grid-empty">
            No rows match filters{' '}
            <SchemaButton type="button" className="lmtq-grid-button" onClick={clearFilters}>
              Clear filters
            </SchemaButton>
          </p>
        ) : null}
        </>}
      </GridScroll>
      {helpOpen ? <HelpDialog onClose={() => setHelpOpen(false)} /> : null}
      {pendingBulk ? (
        <BulkConfirmDialog
          title={pendingBulk.action.label}
          detail={bulkDetail(pendingBulk.action, selectionNotice(pendingBulk.ids.length, mode))}
          confirmLabel={`${pendingBulk.action.label} ${pendingBulk.ids.length} ${pendingBulk.ids.length === 1 ? 'item' : 'items'}`}
          tone={pendingBulk.action.tone ?? 'accent'}
          onCancel={() => setPendingBulk(null)}
          onConfirm={() => {
            const { action, ids, retry } = pendingBulk
            if (!retry) setLastBulk({ id: action.id, ids })
            props.onAction?.(retry ? { id: action.id, ids, retry } : { id: action.id, ids })
            setPendingBulk(null)
          }}
        />
      ) : null}
      {pendingRow ? (
        <BulkConfirmDialog
          title={pendingRow.action.label}
          detail={pendingRow.action.confirm ?? ''}
          confirmLabel={pendingRow.action.label}
          tone={pendingRow.action.tone ?? 'neutral'}
          onCancel={() => setPendingRow(null)}
          onConfirm={() => {
            props.onRowAction?.({ id: pendingRow.action.id, rowId: pendingRow.rowId })
            setPendingRow(null)
          }}
        />
      ) : null}
    </div>
  )
}

function GridScroll<T extends { id: string }>({
  rows,
  scrollRef,
  cards,
  safeIndex,
  label,
  colCount,
  head,
  scrollingRef,
  measure,
  expanded,
  children,
}: {
  rows: readonly T[]
  scrollRef: RefObject<HTMLDivElement | null>
  cards: boolean
  safeIndex: number
  label: string
  colCount: number
  head: ReactNode
  scrollingRef?: MutableRefObject<boolean>
  measure?: boolean
  expanded?: ReadonlySet<string>
  children: (
    shown: { row: T; index: number }[],
    paddingTop: number,
    paddingBottom: number,
    measureRef?: (node: HTMLElement | null) => void,
  ) => ReactNode
}) {
  let detailRows = 0
  if (expanded && expanded.size > 0) {
    for (const row of rows) if (expanded.has(row.id)) detailRows += 1
  }
  return (
    <div ref={scrollRef} className="lmtq-grid-scroll" tabIndex={-1}>
      {cards ? (
        <VirtualBody rows={rows} scrollRef={scrollRef} cards safeIndex={safeIndex} measure={measure} expanded={expanded}>
          {children}
        </VirtualBody>
      ) : (
        <table className="lmtq-grid-table" role="grid" aria-label={label} aria-rowcount={rows.length + detailRows + 2} aria-colcount={colCount}>
          {head}
          <VirtualBody rows={rows} scrollRef={scrollRef} cards={false} safeIndex={safeIndex} scrollingRef={scrollingRef} measure={measure} expanded={expanded}>
            {children}
          </VirtualBody>
        </table>
      )}
    </div>
  )
}

function VirtualBody<T extends { id: string }>({
  rows,
  scrollRef,
  cards,
  safeIndex,
  scrollingRef,
  measure,
  expanded,
  children,
}: {
  rows: readonly T[]
  scrollRef: RefObject<HTMLDivElement | null>
  cards: boolean
  safeIndex: number
  scrollingRef?: MutableRefObject<boolean>
  measure?: boolean
  expanded?: ReadonlySet<string>
  children: (
    shown: { row: T; index: number }[],
    paddingTop: number,
    paddingBottom: number,
    measureRef?: (node: HTMLElement | null) => void,
  ) => ReactNode
}) {
  const virtual = shouldVirtualize(rows.length)
  const estimate = (index: number) => {
    const base = cards ? CARD_HEIGHT : ROW_HEIGHT
    const id = rows[index]?.id
    if (measure && id && expanded?.has(id)) return base + DETAIL_ESTIMATE
    return base
  }
  const virtualizer = useVirtualizer({
    count: virtual ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: measure ? estimate : () => (cards ? CARD_HEIGHT : ROW_HEIGHT),
    ...(measure
      ? {
          measureElement: (element: HTMLElement) => {
            const height = element.offsetHeight
            if (height > 0) return height
            const index = Number(element.getAttribute('data-index'))
            return estimate(Number.isInteger(index) ? index : 0)
          },
        }
      : {}),
    overscan: 0,
    getItemKey: (index) => rows[index]?.id ?? index,
  })
  const virtualizerRef = useRef(virtualizer)
  virtualizerRef.current = virtualizer
  if (scrollingRef) scrollingRef.current = virtualizer.isScrolling
  const openKey = expanded && expanded.size > 0 ? [...expanded].join('\u0000') : ''
  useEffect(() => {
    if (!virtual) return
    virtualizerRef.current.scrollToIndex(safeIndex, { align: 'auto' })
  }, [safeIndex, virtual])
  useEffect(() => {
    if (!measure || !virtual) return
    virtualizerRef.current.measure()
  }, [measure, virtual, openKey])
  const virtualItems = virtual ? virtualizer.getVirtualItems() : []
  const paddingTop = virtualItems[0]?.start ?? 0
  const lastVirtual = virtualItems[virtualItems.length - 1]
  const paddingBottom = lastVirtual ? virtualizer.getTotalSize() - lastVirtual.end : 0
  const shown = virtual
    ? virtualItems.flatMap((item) => {
        const row = rows[item.index]
        return row ? [{ row, index: item.index }] : []
      })
    : rows.map((row, index) => ({ row, index }))
  return children(shown, paddingTop, paddingBottom, measure && virtual ? virtualizer.measureElement : undefined)
}

interface GridCell {
  id: string
  column: {
    id: string
    columnDef: { cell?: unknown }
    getIsPinned: () => false | 'start' | 'end'
    getStart: (position?: 'start') => number
  }
  getContext: () => object
}

interface GridBodyRow {
  id: string
  original: GridRow
  getIsSelected: () => boolean
  getVisibleCells: () => GridCell[]
}

const MemoRow = memo(function MemoRow({
  row,
  rowIndex,
  safeIndex,
  safeColumn,
  failure,
  models,
  present,
  scrolling,
  onOpen,
  onActivate,
  open,
  detail,
  menuFor,
  actionStamp: actionsStamp,
}: {
  row: GridBodyRow
  rowIndex: number
  safeIndex: number
  safeColumn: number
  failure: RowResult | undefined
  models: ColumnModel[]
  present: PresentOptions
  scrolling: boolean
  onOpen?: SchemaGridProps['onRowOpen']
  onActivate: (rowIndex: number, column: number) => void
  open?: boolean
  detail?: ReactNode
  menuFor?: boolean
  actionStamp?: string
}) {
  void present
  void scrolling
  void open
  void menuFor
  void actionsStamp
  const cells = row.getVisibleCells()
  return (
    <>
    <tr
      className={cx('lmtq-grid-row', row.getIsSelected() && 'lmtq-grid-row-selected')}
      aria-selected={row.getIsSelected()}
      aria-rowindex={rowIndex + 3}
      onClick={(event) => {
        const target = event.target
        if (target instanceof HTMLElement && target.closest('a, button, input, label')) return
        onOpen?.(row.original, row.id)
      }}
    >
      {cells.map((cell, index) => {
        const pinned = cell.column.getIsPinned() === 'start'
        const active = rowIndex === safeIndex && index === safeColumn
        const content = (
          <>
            {flexRender(cell.column.columnDef.cell as Parameters<typeof flexRender>[0], cell.getContext())}
            {index === 0 ? <RowFailure failure={failure} /> : null}
          </>
        )
        const shared = {
          role: 'gridcell' as const,
          tabIndex: active ? 0 : -1,
          'data-lmtq-active': active ? 'true' : undefined,
          className: cx('lmtq-grid-cell', cellAlign(models, cell.column.id), pinned && 'lmtq-grid-pin'),
          onFocus: () => onActivate(rowIndex, index),
        }
        if (!pinned) {
          return (
            <td key={cell.id} {...shared}>
              {content}
            </td>
          )
        }
        return (
          <PaintTd key={cell.id} {...shared} geometry={{ left: cell.column.getStart('start') }}>
            {content}
          </PaintTd>
        )
      })}
    </tr>
    {detail ? (
      <tr className="lmtq-grid-detail">
        <td role="gridcell" colSpan={Math.max(cells.length, 1)}>
          {detail}
        </td>
      </tr>
    ) : null}
    </>
  )
})

/** The text a host renderer supplies for a cell, or undefined when it supplies none. */
function rendererText(renderers: SchemaGridProps['cellRenderers'], resolveVirtual: PresentOptions['resolveVirtual']) {
  return (model: ColumnModel, row: GridRow): string | undefined => {
    const textOf = renderers?.[model.display]?.textOf
    if (!textOf) return undefined
    const text = textOf(rawValue(row, model, resolveVirtual), row)
    return typeof text === 'string' ? text : undefined
  }
}

function DataCell({ model, row, options }: { model: ColumnModel; row: GridRow; options: PresentOptions }) {
  return <CellContent view={presentCell(row, model, options)} />
}

function renderModel(
  model: ColumnModel,
  row: GridRow,
  options: PresentOptions,
  renderers: SchemaGridProps['cellRenderers'],
): ReactNode {
  const renderer = renderers?.[model.display]
  if (!renderer) return <DataCell model={model} row={row} options={options} />
  return renderer({ value: rawValue(row, model, options.resolveVirtual), row, column: model })
}

function ExpandButton({ rowId, open, onToggle }: { rowId: string; open: boolean; onToggle: () => void }) {
  return (
    <SchemaButton
      type="button"
      className="lmtq-grid-expand"
      aria-expanded={open}
      aria-label={open ? `Collapse row ${rowId}` : `Expand row ${rowId}`}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
      }}
    >
      <span aria-hidden="true">{open ? '▾' : '▸'}</span>
    </SchemaButton>
  )
}

function RowFailure({ failure }: { failure: RowResult | undefined }) {
  if (!failure || failure.ok) return null
  return <span className="lmtq-grid-row-error">{failure.error ? failure.error : 'Failed'}</span>
}

function SelectAllBox({
  table,
}: {
  table: {
    getIsAllRowsSelected: () => boolean
    getIsSomeRowsSelected: () => boolean
    toggleAllRowsSelected: (value?: boolean) => void
  }
}) {
  const all = table.getIsAllRowsSelected()
  const some = table.getIsSomeRowsSelected()
  return (
    <Checkbox
      tabIndex={-1}
      aria-label="Select all loaded rows"
      checked={all}
      indeterminate={some && !all}
      onChange={() => table.toggleAllRowsSelected(!all)}
      onClick={(event) => event.stopPropagation()}
    />
  )
}

function SortMark({ sorted }: { sorted: false | 'asc' | 'desc' }) {
  if (sorted === 'asc') return <span aria-hidden="true"> ↑</span>
  if (sorted === 'desc') return <span aria-hidden="true"> ↓</span>
  return <span className="lmtq-grid-sr"> sortable</span>
}

function ColumnMenu({
  columns,
  onToggle,
  onMove,
}: {
  columns: { id: string; label: string; visible: boolean }[]
  onToggle: (id: string, visible: boolean) => void
  onMove: (id: string, delta: number) => void
}) {
  return (
    <div className="lmtq-grid-columns">
      <ul>
        {columns.map((column) => (
          <li key={column.id}>
            <label>
              <Checkbox checked={column.visible} onChange={(event) => onToggle(column.id, event.target.checked)} /> {column.label}
            </label>
            <SchemaButton type="button" className="lmtq-grid-button" onClick={() => onMove(column.id, -1)} aria-label={`Move ${column.label} left`}>
              Left
            </SchemaButton>
            <SchemaButton type="button" className="lmtq-grid-button" onClick={() => onMove(column.id, 1)} aria-label={`Move ${column.label} right`}>
              Right
            </SchemaButton>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CardList({
  rows,
  models,
  card,
  present,
  safeIndex,
  results,
  paddingTop,
  paddingBottom,
  onOpen,
  detailOn,
  expanded,
  onToggle,
  renderDetail,
  showActions,
  actionsRowId,
  onActions,
  onRun,
  rowActions,
  cellRenderers,
  measureRef,
}: {
  rows: { row: { id: string; original: GridRow; getIsSelected: () => boolean; toggleSelected: (value?: boolean) => void }; index: number }[]
  models: ColumnModel[]
  card: Extract<ValidatedGrid, { ok: true }>['layout']['card']
  present: PresentOptions
  safeIndex: number
  results: Map<string, RowResult>
  paddingTop: number
  paddingBottom: number
  onOpen?: SchemaGridProps['onRowOpen']
  detailOn?: boolean
  expanded?: ReadonlySet<string>
  onToggle?: (id: string) => void
  renderDetail?: SchemaGridProps['renderRowDetail']
  showActions?: boolean
  actionsRowId?: string | null
  onActions?: (rowId: string | null) => void
  onRun?: (action: RowAction, rowId: string) => void
  rowActions?: SchemaGridProps['rowActions']
  cellRenderers?: SchemaGridProps['cellRenderers']
  measureRef?: (node: HTMLElement | null) => void
}) {
  const presented = cardColumns(models, card)
  const titleModel = presented.title
  const subtitleModel = presented.subtitle
  const fieldIds = presented.fields
  return (
    <PaintUl className="lmtq-grid-cards" aria-label="Cards" geometry={{ paddingTop, paddingBottom }}>
      {rows.map(({ row, index }) => {
        const failure = results.get(row.id)
        const active = index === safeIndex
        const open = expanded?.has(row.id) === true
        const actions = showActions ? (rowActions?.(row.original, row.id) ?? []) : []
        return (
          <li key={row.id} data-index={index} ref={measureRef}>
            <article
              className={cx('lmtq-grid-card', row.getIsSelected() && 'lmtq-grid-row-selected')}
              tabIndex={active ? 0 : -1}
              data-lmtq-active={active ? 'true' : undefined}
              onClick={(event) => {
                const target = event.target
                if (target instanceof HTMLElement && target.closest('a, button, input, label')) return
                onOpen?.(row.original, row.id)
              }}
            >
              <label className="lmtq-grid-card-select">
                <Checkbox
                  tabIndex={-1}
                  aria-label={`Select row ${row.id}`}
                  checked={row.getIsSelected()}
                  onChange={(event) => row.toggleSelected(event.target.checked)}
                />
              </label>
              {detailOn ? <ExpandButton rowId={row.id} open={open} onToggle={() => onToggle?.(row.id)} /> : null}
              {titleModel ? (
                <h3 className="lmtq-grid-card-title">
                  {renderModel(titleModel, row.original, present, cellRenderers)}
                </h3>
              ) : null}
              {subtitleModel ? (
                <p className="lmtq-grid-card-subtitle">
                  {renderModel(subtitleModel, row.original, present, cellRenderers)}
                </p>
              ) : null}
              <dl className="lmtq-grid-card-fields">
                {fieldIds.map((id) => {
                  const model = models.find((item) => item.id === id)
                  if (!model || model.kind === 'select' || model.kind === 'actions') return null
                  return (
                    <div key={id}>
                      <dt>{model.label}</dt>
                      <dd>
                        {renderModel(model, row.original, present, cellRenderers)}
                      </dd>
                    </div>
                  )
                })}
              </dl>
              {actions.length > 0 && onActions && onRun ? (
                <RowActions
                  actions={actions}
                  rowId={row.id}
                  compact
                  opened={actionsRowId === row.id}
                  onOpened={onActions}
                  onRun={onRun}
                />
              ) : null}
              {open && renderDetail ? <div className="lmtq-grid-card-detail">{renderDetail(row.original, row.id)}</div> : null}
              <RowFailure failure={failure} />
            </article>
          </li>
        )
      })}
    </PaintUl>
  )
}

function ErrorState({ messages, onRetry }: { messages: string[]; onRetry?: () => void }) {
  return (
    <div className="lmtq-grid-error" role="alert">
      {messages.map((message) => (
        <p key={message}>{message}</p>
      ))}
      {onRetry ? (
        <SchemaButton type="button" className="lmtq-grid-button" onClick={onRetry}>
          Retry
        </SchemaButton>
      ) : null}
    </div>
  )
}

function initialSorting(layout: Extract<ValidatedGrid, { ok: true }>['layout'], models: ColumnModel[]) {
  const byPointer = new Map(models.map((model) => [model.pointer, model.id]))
  return (layout.defaultSort ?? []).flatMap((sort) => {
    const id = byPointer.get(sort.pointer)
    if (!id) return []
    return [{ id, desc: sort.dir === 'desc' }]
  })
}

function filterText(filters: readonly { id: string; value: unknown }[], id: string): string {
  const found = filters.find((filter) => filter.id === id)
  return typeof found?.value === 'string' ? found.value : ''
}

function setFilter(
  table: { setColumnFilters: (updater: (previous: { id: string; value: unknown }[]) => { id: string; value: unknown }[]) => void },
  id: string,
  value: string,
) {
  table.setColumnFilters((previous) => {
    const rest = previous.filter((filter) => filter.id !== id)
    if (!value) return rest
    return [...rest, { id, value }]
  })
}

function moveColumn(
  table: {
    state: { columnOrder: string[] }
    setColumnOrder: (updater: (previous: string[]) => string[]) => void
    getAllLeafColumns: () => { id: string }[]
  },
  id: string,
  delta: number,
) {
  table.setColumnOrder((previous) => {
    const order = previous.length > 0 ? [...previous] : table.getAllLeafColumns().map((column) => column.id)
    const index = order.indexOf(id)
    const next = index + delta
    if (index < 0 || next < 0 || next >= order.length) return order
    const [moved] = order.splice(index, 1)
    if (!moved) return order
    order.splice(next, 0, moved)
    return order
  })
}

function beginResize(
  event: ReactPointerEvent<HTMLElement>,
  id: string,
  size: number,
  min: number,
  max: number,
  sizingRef: MutableRefObject<(id: string, size: number, min: number, max: number) => void>,
) {
  event.preventDefault()
  event.stopPropagation()
  const handle = event.currentTarget
  handle.setPointerCapture(event.pointerId)
  const startX = event.clientX
  const move = (ev: PointerEvent) => {
    sizingRef.current(id, size + ev.clientX - startX, min, max)
  }
  const stop = () => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', stop)
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', stop)
}

function cellAlign(models: ColumnModel[], id: string): string | undefined {
  const model = models.find((item) => item.id === id)
  return model?.align === 'end' ? 'lmtq-grid-align-end' : undefined
}

function cardColumns(
  models: ColumnModel[],
  card: Extract<ValidatedGrid, { ok: true }>['layout']['card'],
): { title?: ColumnModel; subtitle?: ColumnModel; fields: string[] } {
  if (!card) {
    const pinned = models.find((model) => model.pin === 'left' && model.kind !== 'select' && model.kind !== 'actions')
    const text = models.find((model) => model.kind === 'field' && model.display === 'text')
    const title = pinned ?? text
    const fields = models.filter((model) => model.kind !== 'select' && model.kind !== 'actions' && !model.hidden).map((model) => model.id)
    return { title, fields }
  }
  return {
    title: models.find((model) => model.id === card.title),
    subtitle: card.subtitle ? models.find((model) => model.id === card.subtitle) : undefined,
    fields: card.fields,
  }
}

function selectionNotice(count: number, mode: 'client' | 'server'): string {
  if (mode === 'server') return `${count} selected on this page`
  return `${count} selected in the loaded rows`
}

function hiddenVisibility(models: ColumnModel[]): Record<string, boolean> {
  return Object.fromEntries(models.filter((model) => model.hidden).map((model) => [model.id, false]))
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function pinnedColumnIds(models: readonly ColumnModel[], detailOn: boolean): string[] {
  return [...(detailOn ? [EXPAND_COLUMN] : []), ...models.filter((model) => model.pin === 'left').map((model) => model.id)]
}

function columnOrderOf(models: readonly ColumnModel[], detailOn: boolean): string[] {
  return [...(detailOn ? [EXPAND_COLUMN] : []), ...models.map((model) => model.id)]
}

function orderWithRuntime(order: readonly string[], models: readonly ColumnModel[], detailOn: boolean): string[] {
  const next = order.filter((id) => id !== EXPAND_COLUMN)
  const extras = models.map((model) => model.id).filter((id) => !next.includes(id))
  return [...(detailOn ? [EXPAND_COLUMN] : []), ...next, ...extras]
}

function savedColumnState(
  layoutColumns: readonly ColumnModel[],
  order: readonly string[],
  visibility: Record<string, boolean>,
  sizing: Record<string, number>,
  models: readonly ColumnModel[],
): { order: string[]; hidden: string[]; width: Record<string, number> } {
  const ids = new Set(layoutColumns.map((column) => column.id))
  const current = order.length > 0 ? order : models.map((model) => model.id)
  const width: Record<string, number> = {}
  for (const [id, size] of Object.entries(sizing)) {
    if (ids.has(id)) width[id] = size
  }
  return {
    order: current.filter((id) => ids.has(id)),
    hidden: models.filter((model) => ids.has(model.id) && visibility[model.id] === false).map((model) => model.id),
    width,
  }
}

function resolvedBulk(bulkActions: SchemaGridProps['bulkActions'], ids: readonly string[]): readonly BulkAction[] {
  if (!bulkActions) return []
  return typeof bulkActions === 'function' ? bulkActions(ids) : bulkActions
}

function bulkDetail(action: BulkAction, fallback: string): string {
  if (typeof action.confirm === 'string') return action.confirm
  return action.detail ?? fallback
}

type PendingBulk = { action: BulkAction; ids: string[]; retry?: 'failed' | 'remaining' }

function retryOffer(
  bulkActions: SchemaGridProps['bulkActions'],
  last: { id: string } | null,
  ids: readonly string[],
): BulkAction | undefined {
  if (!last || ids.length === 0) return undefined
  const action = resolvedBulk(bulkActions, ids).find((item) => item.id === last.id)
  if (!action || action.disabled || action.retry !== true) return undefined
  return action
}

function bulkRetry(last: { id: string; ids: string[] } | null, results: Map<string, RowResult>): { failed: string[]; remaining: string[] } {
  if (!last) return { failed: [], remaining: [] }
  const failed = last.ids.filter((id) => results.get(id)?.ok === false)
  const remaining = last.ids.filter((id) => results.get(id)?.ok !== true)
  return { failed, remaining }
}

function BulkActionButton({ action, onRun }: { action: BulkAction; onRun: () => void }) {
  const reasonId = useId()
  const reason = typeof action.reason === 'string' && action.reason.length > 0 ? action.reason : undefined
  return (
    <>
      <SchemaButton
        type="button"
        className={cx('lmtq-grid-button', `lmtq-grid-button-${action.tone ?? 'accent'}`)}
        aria-disabled={action.disabled ? true : undefined}
        aria-describedby={reason ? reasonId : undefined}
        title={reason}
        onClick={onRun}
      >
        <HostText value={action.label} />
      </SchemaButton>
      {reason ? (
        <span id={reasonId} className="lmtq-grid-sr">
          <HostText value={reason} />
        </span>
      ) : null}
    </>
  )
}

function actionStamp(rowActions: SchemaGridProps['rowActions'], row: GridRow, id: string): string {
  if (!rowActions) return ''
  return rowActions(row, id)
    .map((action) => [action.id, action.disabled ? '1' : '0', action.label, action.reason ?? '', action.confirm ?? ''].join('\u0001'))
    .join('\u0002')
}
