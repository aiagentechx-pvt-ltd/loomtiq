import { z } from 'zod'
import { nestedTooDeep } from './guards.js'
import { LIMITS } from './limits.js'
import { errorOf, type SchemaError } from './problem.js'
import { gridLayoutSchema, type GridLayout } from './schema.js'
import { findUnsafeKeys } from './unsafe.js'
import { utf8Length } from './utf8.js'

export const GRID_QUERY_OPS = [
  'eq',
  'ne',
  'in',
  'contains',
  'lt',
  'lte',
  'gt',
  'gte',
  'before',
  'after',
  'empty',
  'filled',
] as const

export type GridQueryOp = (typeof GRID_QUERY_OPS)[number]

const NO_VALUE = new Set<GridQueryOp>(['empty', 'filled'])
const MAX_IN = 50

const sortSchema = z
  .object({
    pointer: z.string().min(1).max(512),
    dir: z.enum(['asc', 'desc']),
  })
  .strict()

const filterSchema = z
  .object({
    pointer: z.string().min(1).max(512),
    op: z.enum(GRID_QUERY_OPS),
    value: z.unknown().optional(),
  })
  .strict()

const queryFields = {
  sort: z.array(sortSchema).max(3),
  filters: z.array(filterSchema).max(20),
  q: z.string().max(200).optional(),
}

export const gridQuerySchema = z
  .object({
    page: z
      .object({
        size: z.number().int().min(1).max(200),
        cursor: z.string().max(512).optional(),
        index: z.number().int().nonnegative().optional(),
      })
      .strict(),
    ...queryFields,
  })
  .strict()

export const viewQuerySchema = z.object(queryFields).strict()

const columnStateSchema = z
  .object({
    order: z.array(z.string().min(1).max(80)).max(200),
    hidden: z.array(z.string().min(1).max(80)).max(200),
    width: z.record(z.string().min(1).max(80), z.number().int().min(60).max(480)),
  })
  .strict()

export const savedViewSchema = z
  .object({
    id: z.string().min(1).max(120),
    name: z.string().min(1).max(LIMITS.maxLabelLength),
    scope: z.enum(['shared', 'personal']),
    query: viewQuerySchema,
    columns: columnStateSchema.optional(),
  })
  .strict()

export type GridQuery = z.infer<typeof gridQuerySchema>
export type ViewQuery = z.infer<typeof viewQuerySchema>
export type SavedView = z.infer<typeof savedViewSchema>

export interface GridQueryOptions {
  /** Byte ceiling decided before the query is walked. Defaults to the record limit. */
  maxBytes?: number
}

/**
 * Reject a grid query the published layout does not allow.
 * Hosts run this before translating pointers to SQL, and bind values.
 * Pointers are accepted only when they equal a layout column pointer.
 */
export function checkGridQuery(layout: unknown, query: unknown, options: GridQueryOptions = {}): SchemaError[] {
  const guarded = guardValue(query, options.maxBytes ?? LIMITS.maxRecordBytes, 'Query')
  if (guarded.length > 0) return guarded
  const parsed = gridQuerySchema.safeParse(query)
  if (!parsed.success) return zodErrors(parsed.error.issues)
  return allowQuery(layout, parsed.data.sort, parsed.data.filters)
}

/** A saved view is host state, not part of the Grid Layout. A view with errors is not applied. */
export function checkSavedView(layout: unknown, view: unknown, options: GridQueryOptions = {}): SchemaError[] {
  const guarded = guardValue(view, options.maxBytes ?? LIMITS.maxRecordBytes, 'View')
  if (guarded.length > 0) return guarded
  const parsed = savedViewSchema.safeParse(view)
  if (!parsed.success) return zodErrors(parsed.error.issues)
  const errors = allowQuery(layout, parsed.data.query.sort, parsed.data.query.filters)
  if (parsed.data.columns) errors.push(...columnErrors(layout, parsed.data.columns))
  return errors
}

function guardValue(value: unknown, maxBytes: number, label: string): SchemaError[] {
  const measured = measure(value, label)
  if ('error' in measured) return [measured.error]
  if (measured.bytes > maxBytes) return [errorOf('', 'limit', `${label} is too large`, { limit: maxBytes })]
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return [errorOf('', 'query', `${label} must be an object`, {})]
  }
  if (nestedTooDeep(value)) {
    return [errorOf('', 'limit', `${label} is nested too deeply`, { limit: LIMITS.maxRecordDepth })]
  }
  const unsafe: SchemaError[] = []
  for (const hit of findUnsafeKeys(value)) {
    unsafe.push(errorOf(hit.pointer, 'unsafeKey', 'This field name is not allowed', { key: hit.key }))
  }
  return unsafe
}

function measure(value: unknown, label: string): { bytes: number } | { error: SchemaError } {
  if (value === undefined) return { error: errorOf('', 'query', `${label} must be an object`, {}) }
  try {
    const text = JSON.stringify(value)
    if (typeof text !== 'string') return { error: errorOf('', 'query', `${label} must be JSON`, {}) }
    return { bytes: utf8Length(text) }
  } catch (error) {
    if (error instanceof RangeError) {
      return { error: errorOf('', 'limit', `${label} is nested too deeply`, { limit: LIMITS.maxRecordDepth }) }
    }
    return { error: errorOf('', 'limit', `${label} is not serialisable JSON`, {}) }
  }
}

function allowQuery(
  layout: unknown,
  sort: readonly { pointer: string; dir: 'asc' | 'desc' }[],
  filters: readonly { pointer: string; op: GridQueryOp; value?: unknown }[],
): SchemaError[] {
  const parsedLayout = layoutColumns(layout)
  if (!parsedLayout.ok) return parsedLayout.errors
  const errors: SchemaError[] = []
  sort.forEach((item, index) => {
    const column = parsedLayout.columns.find((candidate) => candidate.pointer === item.pointer)
    const pointer = `/sort/${index}/pointer`
    if (!column) {
      errors.push(errorOf(pointer, 'query', `Sort column ${item.pointer} is not in the layout`, { pointer: item.pointer }))
      return
    }
    if (column.sortable !== true) errors.push(errorOf(pointer, 'query', `Sort is not allowed on ${item.pointer}`, { pointer: item.pointer }))
  })
  filters.forEach((item, index) => {
    const column = parsedLayout.columns.find((candidate) => candidate.pointer === item.pointer)
    const pointer = `/filters/${index}/pointer`
    if (!column) {
      errors.push(errorOf(pointer, 'query', `Filter column ${item.pointer} is not in the layout`, { pointer: item.pointer }))
      return
    }
    if (column.filterable !== true) {
      errors.push(errorOf(pointer, 'query', `Filter is not allowed on ${item.pointer}`, { pointer: item.pointer }))
      return
    }
    const valueError = filterValueError(item, index)
    if (valueError) errors.push(valueError)
  })
  return errors
}

function filterValueError(filter: { op: GridQueryOp; value?: unknown }, index: number): SchemaError | undefined {
  const hasValue = Object.hasOwn(filter, 'value')
  if (NO_VALUE.has(filter.op)) {
    if (hasValue) return errorOf(`/filters/${index}/value`, 'query', `Filter ${filter.op} does not take a value`, {})
    return undefined
  }
  if (!hasValue) return errorOf(`/filters/${index}/value`, 'query', 'Filter value is required', {})
  const value = filter.value
  if (filter.op === 'in') {
    if (!Array.isArray(value) || value.length === 0 || value.length > MAX_IN || value.some((item) => !isLiteral(item))) {
      return errorOf(`/filters/${index}/value`, 'query', `Filter in accepts 1 to ${MAX_IN} text, number, or boolean values`, {})
    }
    return undefined
  }
  if (!isLiteral(value)) {
    return errorOf(`/filters/${index}/value`, 'query', 'Filter value must be text, a number, or a boolean', {})
  }
  return undefined
}

function isLiteral(value: unknown): value is string | number | boolean {
  if (typeof value === 'string' || typeof value === 'boolean') return true
  return typeof value === 'number' && Number.isFinite(value)
}

function columnErrors(layout: unknown, columns: { order: string[]; hidden: string[]; width: Record<string, number> }): SchemaError[] {
  const parsedLayout = layoutColumns(layout)
  if (!parsedLayout.ok) return parsedLayout.errors
  const ids = parsedLayout.columns.map((column) => column.id)
  const known = new Set(ids)
  const errors: SchemaError[] = []
  const order = columns.order
  if (order.length !== ids.length || new Set(order).size !== order.length || order.some((id) => !known.has(id))) {
    errors.push(errorOf('/columns/order', 'query', 'Column order must list every column once', {}))
  }
  for (const id of columns.hidden) {
    if (!known.has(id)) errors.push(errorOf('/columns/hidden', 'query', `Unknown column "${id}"`, { key: id }))
  }
  for (const id of Object.keys(columns.width)) {
    if (!known.has(id)) errors.push(errorOf(`/columns/width/${id}`, 'query', `Unknown column "${id}"`, { key: id }))
  }
  return errors
}

function layoutColumns(layout: unknown): { ok: true; columns: GridLayout['columns'] } | { ok: false; errors: SchemaError[] } {
  const measured = measure(layout, 'Grid Layout')
  if ('error' in measured) return { ok: false, errors: [measured.error] }
  if (measured.bytes > LIMITS.maxSchemaBytes) {
    return { ok: false, errors: [errorOf('', 'limit', 'Grid Layout is too large', { limit: LIMITS.maxSchemaBytes })] }
  }
  const parsed = gridLayoutSchema.safeParse(layout)
  if (!parsed.success) return { ok: false, errors: [errorOf('', 'query', 'Grid Layout is not valid', {})] }
  return { ok: true, columns: parsed.data.columns }
}

function zodErrors(issues: readonly { code: string; message: string; path: PropertyKey[]; keys?: readonly string[] }[]): SchemaError[] {
  const errors: SchemaError[] = []
  for (const issue of issues) {
    const pointer = `/${issue.path.map((part) => String(part)).join('/')}`
    if (issue.code === 'unrecognized_keys' && issue.keys) {
      for (const key of issue.keys) {
        errors.push(errorOf(pointer === '/' ? '' : pointer, 'query', `Unrecognized key "${key}"`, { key }))
      }
      continue
    }
    errors.push(errorOf(pointer === '/' ? '' : pointer, 'query', issue.message, {}))
  }
  return errors
}
