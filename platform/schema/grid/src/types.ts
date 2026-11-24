import type { ReactNode } from 'react'
import type { SchemaDataSource, GridQuery, SavedView, ViewQuery } from '@loomtiq/schema-core'
import type { ColumnModel } from './columns.js'

export type { GridQuery, SavedView, ViewQuery } from '@loomtiq/schema-core'

export interface BulkAction {
  id: string
  label: string
  tone?: 'danger' | 'neutral' | 'accent'
  /**
   * `true` or omitted asks first. `false` runs at once. A string is the confirm sentence.
   * A danger tone always asks first.
   */
  confirm?: boolean | string
  /** Host-supplied sentence shown in the confirm dialog when `confirm` is not a string. */
  detail?: string
  disabled?: boolean
  /** Why it is disabled. Shown as the tooltip and as `aria-describedby` text. */
  reason?: string
  /**
   * When true, a failed run of this action offers Retry failed and Retry remaining.
   * Omit it and those buttons stay hidden, including for hosts that already pass `rowResults`.
   */
  retry?: boolean
}

export interface RowAction {
  id: string
  label: string
  tone?: 'danger' | 'neutral' | 'accent'
  disabled?: boolean
  /** Why it is disabled. Shown as the tooltip and as `aria-describedby` text. */
  reason?: string
  /** Present: lmtq confirms first, with this sentence. Absent: the action runs at once. */
  confirm?: string
}

export type CellRenderer = ((cell: {
  value: unknown
  row: Record<string, unknown>
  column: ColumnModel
  tone?: string
}) => ReactNode) & {
  /** Plain text used for sort and in-grid search. Omit it and the formatted value is used. */
  textOf?: (value: unknown, row: Record<string, unknown>) => string
}

export interface RowResult {
  id: string
  ok: boolean
  error?: string
}

export interface SchemaGridProps {
  dataSchema: unknown
  /** A Grid Layout. Invalid documents render an error, not a guessed grid. */
  layout: unknown
  rows: readonly Record<string, unknown>[]
  mode?: 'client' | 'server'
  hasMore?: boolean
  loading?: boolean
  /** A message for the error state. Pass a sentence, not an exception or a stack. */
  error?: string
  emptyMessage?: string
  onRetry?: () => void
  onRowOpen?: (row: Record<string, unknown>, id: string) => void
  onSelectionChange?: (ids: string[]) => void
  /** When set, selection is controlled by the host. */
  selectedIds?: readonly string[]
  /** A list, or a function of the current selection. The function can disable an action and say why. */
  bulkActions?: readonly BulkAction[] | ((ids: readonly string[]) => readonly BulkAction[])
  onAction?: (action: { id: string; ids: string[]; retry?: 'failed' | 'remaining' }) => void
  /**
   * Per-row actions. The host returns the list for that row.
   * The grid appends a trailing `$actions` column when the layout omits it.
   * A layout column with pointer `$actions` places or hides that column.
   * Press `a` on the active cell to focus the row's actions.
   */
  rowActions?: (row: Record<string, unknown>, id: string) => readonly RowAction[]
  onRowAction?: (action: { id: string; rowId: string }) => void
  rowResults?: readonly RowResult[]
  /** Detail under an expanded row. Omit it and rows do not expand. */
  renderRowDetail?: (row: Record<string, unknown>, id: string) => ReactNode
  /** Controlled expansion. Omit it and the grid keeps the open rows. */
  expandedIds?: readonly string[]
  onExpandedChange?: (ids: string[]) => void
  /** Server mode emits this when sort, filter, or search changes. Also emitted once on mount. */
  onQueryChange?: (query: GridQuery) => void
  /**
   * Server-mode row count from the host. Loaded `rows.length` is not a count.
   * Omit it and the grid says the host did not provide one.
   */
  total?: number
  totalIsEstimate?: boolean
  /** Host-stored views. They are not written into the Grid Layout. */
  views?: readonly SavedView[]
  activeViewId?: string
  onViewSelect?: (id: string) => void
  onSaveView?: (draft: { query: ViewQuery; columns: { order: string[]; hidden: string[]; width: Record<string, number> } }) => void
  /** Virtual column pointers including the `$` prefix. `$select` and `$actions` are always known. */
  virtualColumns?: readonly string[]
  /** Host display names. A name in this list is legal; the cell still says when no painter exists. */
  displays?: readonly string[]
  /** Painters keyed by the layout column `display`. A missing painter keeps the "not available" message. */
  cellRenderers?: Record<string, CellRenderer>
  resolveVirtual?: (pointer: string, row: Record<string, unknown>) => unknown
  /** Checked before tag rules. Unknown tones are ignored. */
  toneFor?: (value: string) => string | undefined
  dataSources?: readonly SchemaDataSource[]
  /** Locale for numbers and currency. Dates use the fixed styles. */
  locale?: string
  theme?: 'light' | 'dark'
  /** Accessible name of the grid. Defaults to "Grid". */
  label?: string
  /**
   * `search` omitted or `'loaded'` keeps the loaded-row search.
   * `'host'` keeps the box, emits the text through `onQueryChange`, and does not filter locally.
   * `false` hides the box. `count: false` hides the server-mode count line.
   */
  features?: { search?: false | 'loaded' | 'host'; count?: boolean }
}
