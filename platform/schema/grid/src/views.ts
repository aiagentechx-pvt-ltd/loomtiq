import { checkSavedView, type GridLayout, type GridQuery, type SavedView, type ViewQuery } from '@loomtiq/schema-core'

export interface ViewColumn {
  id: string
  pointer: string
}

export interface ViewPlan {
  query: GridQuery
  sorting: { id: string; desc: boolean }[]
  columnFilters: { id: string; value: string }[]
  globalFilter: string
  columns?: { order: string[]; hidden: string[]; width: Record<string, number> }
}

/** A rejected view changes nothing. Client mode does not treat other operators as contains. */
export function planSavedView(
  mode: 'client' | 'server',
  layout: GridLayout,
  columns: readonly ViewColumn[],
  view: SavedView,
): { ok: true; plan: ViewPlan } | { ok: false; messages: string[] } {
  const errors = checkSavedView(layout, view)
  if (errors.length > 0) return { ok: false, messages: errors.map((error) => error.message) }
  if (mode === 'client' && view.query.filters.some((filter) => filter.op !== 'contains')) {
    return { ok: false, messages: ['This view uses a filter client mode cannot apply'] }
  }
  const byPointer = new Map(columns.map((column) => [column.pointer, column.id]))
  const sorting: { id: string; desc: boolean }[] = []
  for (const sort of view.query.sort) {
    const id = byPointer.get(sort.pointer)
    if (!id) return { ok: false, messages: [`Sort column ${sort.pointer} is not in the layout`] }
    sorting.push({ id, desc: sort.dir === 'desc' })
  }
  const columnFilters: { id: string; value: string }[] = []
  for (const filter of view.query.filters) {
    const id = byPointer.get(filter.pointer)
    if (!id) return { ok: false, messages: [`Filter column ${filter.pointer} is not in the layout`] }
    if (filter.value !== undefined) columnFilters.push({ id, value: String(filter.value) })
  }
  const query: GridQuery = {
    page: { size: layout.pageSize ?? 50 },
    sort: view.query.sort.map((sort) => ({ pointer: sort.pointer, dir: sort.dir })),
    filters: view.query.filters.map((filter) => ({
      pointer: filter.pointer,
      op: filter.op,
      ...(Object.hasOwn(filter, 'value') ? { value: filter.value } : {}),
    })),
    ...(view.query.q ? { q: view.query.q } : {}),
  }
  return {
    ok: true,
    plan: {
      query,
      sorting,
      columnFilters,
      globalFilter: view.query.q ?? '',
      columns: view.columns
        ? { order: [...view.columns.order], hidden: [...view.columns.hidden], width: { ...view.columns.width } }
        : undefined,
    },
  }
}

export function viewQueryFrom(query: GridQuery): ViewQuery {
  return {
    sort: query.sort.map((sort) => ({ pointer: sort.pointer, dir: sort.dir })),
    filters: query.filters.map((filter) => ({
      pointer: filter.pointer,
      op: filter.op as ViewQuery['filters'][number]['op'],
      ...(Object.hasOwn(filter, 'value') ? { value: filter.value } : {}),
    })),
    ...(query.q ? { q: query.q } : {}),
  }
}
