import type { GridLayout } from '@loomtiq/schema-core'
import type { ColumnModel } from './columns.js'
import { compareValues, plainText, presentCell, type PresentOptions } from './format.js'
import type { GridQuery } from '@loomtiq/schema-core'

export function rowHaystack(
  row: Record<string, unknown>,
  columns: readonly ColumnModel[],
  options: PresentOptions,
  visible?: ReadonlySet<string>,
  textFor?: (column: ColumnModel, row: Record<string, unknown>) => string | undefined,
): string {
  let text = ''
  for (const column of columns) {
    if (column.kind === 'select' || column.kind === 'actions') continue
    if (visible ? !visible.has(column.id) : column.hidden) continue
    const custom = textFor?.(column, row)
    text += custom !== undefined ? custom : plainText(presentCell(row, column, options))
    text += '\n'
  }
  return text.toLowerCase()
}

/** Reads each row's text once and keeps it for as long as the returned function is kept. */
export function cachedRowText(
  textOf: (row: Record<string, unknown>) => string,
): (row: Record<string, unknown>) => string {
  const textByRow = new WeakMap<Record<string, unknown>, string>()
  return (row) => {
    const known = textByRow.get(row)
    if (known !== undefined) return known
    const text = textOf(row)
    textByRow.set(row, text)
    return text
  }
}

export function matchesText(haystack: string, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return haystack.toLowerCase().includes(needle)
}

export function compareRows(left: unknown, right: unknown): number {
  return compareValues(left, right)
}

export function toGridQuery(
  layout: GridLayout,
  columns: readonly ColumnModel[],
  sorting: readonly { id: string; desc: boolean }[],
  columnFilters: readonly { id: string; value: unknown }[],
  globalFilter: unknown,
): GridQuery {
  const byId = new Map(columns.map((column) => [column.id, column.pointer]))
  const q = typeof globalFilter === 'string' ? globalFilter.slice(0, 200) : undefined
  return {
    page: { size: layout.pageSize ?? 50 },
    sort: sorting.slice(0, 3).map((sort) => ({
      pointer: byId.get(sort.id) ?? sort.id,
      dir: sort.desc ? 'desc' : 'asc',
    })),
    filters: columnFilters.slice(0, 20).map((filter) => ({
      pointer: byId.get(filter.id) ?? filter.id,
      op: 'contains',
      value: filter.value,
    })),
    ...(q ? { q } : {}),
  }
}
