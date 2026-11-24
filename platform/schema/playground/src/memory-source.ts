import type { DataSourceColumn, SchemaDataSource, LookupFilter, LookupPaging, LookupRow } from '@loomtiq/schema-core'

export interface SupplierRow {
  code: string
  name: string
  city: string
  country: string
}

export const SUPPLIERS: readonly SupplierRow[] = [
  { code: 'NWG-001', name: 'Northwind Glass', city: 'Riverside', country: 'IN' },
  { code: 'S-0042', name: 'Harbor Steel', city: 'Northgate', country: 'IN' },
  { code: 'IN-9', name: 'Andes Copper', city: 'Lima', country: 'PE' },
]

export function supplierSource(nameForNorthwind = 'Northwind Glass'): SchemaDataSource {
  const rows = SUPPLIERS.map((row) => (row.code === 'NWG-001' ? { ...row, name: nameForNorthwind } : { ...row }))
  return memoryTable({
    id: 'suppliers',
    label: 'Suppliers',
    description: 'Supplier list',
    valueColumn: 'code',
    rows,
    columns: [
      { name: 'code', label: 'Code', key: true, type: 'string' },
      { name: 'name', label: 'Name', type: 'string', searchable: true },
      { name: 'city', label: 'City', type: 'string' },
      { name: 'country', label: 'Country', type: 'string' },
    ],
  })
}

export function memoryTable(input: {
  id: string
  label: string
  description?: string
  valueColumn: string
  rows: readonly Record<string, string>[]
  columns: readonly DataSourceColumn[]
  minQueryLength?: number
}): SchemaDataSource {
  const minQueryLength = input.minQueryLength ?? 1
  return {
    id: input.id,
    label: input.label,
    description: input.description,
    minQueryLength,
    async listColumns() {
      return input.columns.map((column) => ({ ...column }))
    },
    async search(query, filters, paging) {
      const text = query.trim()
      if (text === '' || text.length < minQueryLength) return { rows: [], minQueryLength }
      const matched = input.rows.filter((row) => matches(row, text, input.valueColumn) && passes(row, filters))
      return pageOf(matched, input.valueColumn, input.columns.map((column) => column.name), paging, minQueryLength)
    },
    async getByKey(keys, opts) {
      const wanted = new Set(keys.slice(0, 200).map((key) => String(key)))
      const names = opts.columns ?? []
      const rows: LookupRow[] = []
      for (const row of input.rows) {
        const key = row[opts.valueColumn]
        if (key === undefined || !wanted.has(key)) continue
        rows.push({ key, values: pick(row, names) })
      }
      return rows
    },
  }
}

function matches(row: Record<string, string>, query: string, valueColumn: string): boolean {
  const needle = query.toLowerCase()
  const name = row.name?.toLowerCase() ?? ''
  const key = row[valueColumn]?.toLowerCase() ?? ''
  return name.includes(needle) || key.includes(needle)
}

function passes(row: Record<string, string>, filters: readonly LookupFilter[]): boolean {
  return filters.every((filter) => row[filter.column] === String(filter.value))
}

function pageOf(
  rows: readonly Record<string, string>[],
  valueColumn: string,
  columns: readonly string[],
  paging: LookupPaging,
  minQueryLength: number,
): { rows: LookupRow[]; nextCursor?: string; minQueryLength: number } {
  const limit = paging.limit === 25 || paging.limit === 50 ? paging.limit : 10
  const offset = cursorOf(paging.cursor)
  const slice = rows.slice(offset, offset + limit)
  const next = offset + slice.length
  return {
    rows: slice.map((row) => ({ key: row[valueColumn] ?? '', values: pick(row, columns) })),
    nextCursor: next < rows.length ? String(next) : undefined,
    minQueryLength,
  }
}

function cursorOf(cursor: string | undefined): number {
  if (!cursor) return 0
  const value = Number(cursor)
  if (!Number.isInteger(value) || value < 0) return 0
  return value
}

function pick(row: Record<string, string>, columns: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const column of columns) {
    const value = row[column]
    if (value !== undefined) values[column] = value
  }
  return values
}
