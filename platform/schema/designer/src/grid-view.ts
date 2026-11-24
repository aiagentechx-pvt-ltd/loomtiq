import { DISPLAYS, classifyDisplay, fieldKind, type FieldKind } from '@loomtiq/schema-core'
import { sampleRecord } from './sample.js'
import { isRecord, readOwn } from './tree.js'
import type { GridDesignerDoc, JsonType } from './types.js'

const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

export interface RailField {
  pointer: string
  label: string
  placed: boolean
  kind: 'field' | 'virtual'
  fieldKind?: FieldKind
  type?: JsonType
}

export interface ColumnView {
  id: string
  pointer: string
  label: string
  width?: number
  pin?: 'left' | null
  hidden: boolean
  align?: 'start' | 'end'
  sortable: boolean
  filterable: boolean
  display?: string
  tagRules: { match: string | number | boolean; tone: string; label?: string }[]
  tagFallback?: string
  currency?: string
  dateStyle?: string
  decimals?: number
  thresholds?: { low: number; mid: number }
  labelColumn?: string
}

export interface HostDisplayOffer {
  name: string
  appliesTo: readonly string[]
}

export function columnsOf(doc: GridDesignerDoc): ColumnView[] {
  const columns = doc.gridLayout.columns
  if (!Array.isArray(columns)) return []
  const views: ColumnView[] = []
  for (const column of columns) {
    if (!isRecord(column) || typeof column.id !== 'string' || typeof column.pointer !== 'string') continue
    views.push({
      id: column.id,
      pointer: column.pointer,
      label: typeof column.label === 'string' ? column.label : column.pointer,
      width: typeof column.width === 'number' ? column.width : undefined,
      pin: column.pin === 'left' || column.pin === null ? column.pin : undefined,
      hidden: column.hidden === true,
      align: column.align === 'start' || column.align === 'end' ? column.align : undefined,
      sortable: column.sortable === true,
      filterable: column.filterable === true,
      display: typeof column.display === 'string' ? column.display : undefined,
      tagRules: tagRulesOf(column.tagRules),
      tagFallback: typeof column.tagFallback === 'string' ? column.tagFallback : undefined,
      currency: typeof column.currency === 'string' ? column.currency : undefined,
      dateStyle: typeof column.dateStyle === 'string' ? column.dateStyle : undefined,
      decimals: typeof column.decimals === 'number' ? column.decimals : undefined,
      thresholds: thresholdsOf(column.thresholds),
      labelColumn: typeof column.labelColumn === 'string' ? column.labelColumn : undefined,
    })
  }
  return views
}

export function railOf(doc: GridDesignerDoc, virtualColumns: readonly { id: string; label: string; type?: JsonType }[]): RailField[] {
  const placed = new Set(columnsOf(doc).map((column) => column.pointer))
  const fields = walkFields(doc.dataSchema).map((field) => ({ ...field, placed: placed.has(field.pointer) }))
  const virtuals: RailField[] = [
    { pointer: '$select', label: 'Select', placed: placed.has('$select'), kind: 'virtual' },
    { pointer: '$actions', label: 'Actions', placed: placed.has('$actions'), kind: 'virtual' },
  ]
  for (const column of virtualColumns) {
    if (!/^\$[A-Za-z][A-Za-z0-9]{0,40}$/.test(column.id) || column.id === '$select' || column.id === '$actions') continue
    virtuals.push({
      pointer: column.id,
      label: column.label,
      placed: placed.has(column.id),
      kind: 'virtual',
      type: column.type,
    })
  }
  return [...fields, ...virtuals]
}

export function schemaAt(schema: unknown, pointer: string): Record<string, unknown> | undefined {
  if (!pointer.startsWith('/')) return undefined
  let current: unknown = schema
  for (const segment of pointer.split('/').slice(1)) {
    if (!isRecord(current)) return undefined
    if (segment === '*') {
      if (!isRecord(current.items)) return undefined
      current = current.items
      continue
    }
    const name = decodeURIComponent(segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    if (UNSAFE.has(name) || !isRecord(current.properties)) return undefined
    const child = readOwn(current.properties, name)
    if (!isRecord(child)) return undefined
    current = child
  }
  return isRecord(current) ? current : undefined
}

/** Built-in displays `classifyDisplay` accepts, plus host displays whose `appliesTo` includes this field. */
export function offeredDisplays(schema: Record<string, unknown> | undefined, host: readonly HostDisplayOffer[]): string[] {
  const target = schema ?? { type: 'string' }
  const builtin = DISPLAYS.filter((name) => classifyDisplay(name, target, new Set()) === undefined)
  const custom = host.filter((item) => applies(item.appliesTo, target)).map((item) => item.name)
  return [...new Set([...builtin, ...custom])]
}

export function scalarFields(schema: unknown): { pointer: string; label: string }[] {
  return walkFields(schema).filter((field) => field.fieldKind === 'string' || field.fieldKind === 'number' || field.fieldKind === 'integer' || field.fieldKind === 'boolean')
}

export function suggestedValues(
  schema: Record<string, unknown> | undefined,
  pointer: string,
  rows: readonly unknown[],
): Array<string | number | boolean> {
  const values: Array<string | number | boolean> = []
  if (schema && Array.isArray(schema.enum)) {
    for (const item of schema.enum) if (isScalar(item)) values.push(item)
  }
  for (const row of rows) {
    if (!isRecord(row)) continue
    const value = valueAt(row, pointer)
    if (isScalar(value)) values.push(value)
  }
  const seen = new Set<string>()
  const unique: Array<string | number | boolean> = []
  for (const value of values) {
    const key = `${typeof value}:${String(value)}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(value)
    if (unique.length === 30) break
  }
  return unique
}

export function sampleRows(schema: unknown, sampleData: readonly unknown[] | undefined): Record<string, unknown>[] {
  if (sampleData && sampleData.length > 0) {
    return sampleData.filter((row): row is Record<string, unknown> => isRecord(row))
  }
  const one = sampleRecord(schema)
  return Object.keys(one).length > 0 ? [one] : []
}

function walkFields(schema: unknown): RailField[] {
  const fields: RailField[] = []
  walk(schema, '', fields, 0)
  return fields
}

function walk(schema: unknown, pointer: string, fields: RailField[], depth: number) {
  if (depth > 5 || !isRecord(schema) || !isRecord(schema.properties)) return
  for (const name of Object.keys(schema.properties)) {
    if (UNSAFE.has(name)) continue
    const child = readOwn(schema.properties, name)
    if (!isRecord(child)) continue
    const next = `${pointer}/${name}`
    const kind = fieldKind(child)
    if (kind === 'object') {
      walk(child, next, fields, depth + 1)
      continue
    }
    fields.push({
      pointer: next,
      label: typeof child.title === 'string' && child.title.length > 0 ? child.title : name,
      placed: false,
      kind: 'field',
      fieldKind: kind,
    })
  }
}

function applies(appliesTo: readonly string[], schema: Record<string, unknown>): boolean {
  const kind = fieldKind(schema)
  const type =
    kind === 'integer' || kind === 'number' || kind === 'boolean' || kind === 'string' || kind === 'object'
      ? kind
      : kind === 'empty'
        ? undefined
        : 'array'
  return type !== undefined && appliesTo.includes(type)
}

function tagRulesOf(value: unknown): ColumnView['tagRules'] {
  if (!Array.isArray(value)) return []
  const rules: ColumnView['tagRules'] = []
  for (const rule of value) {
    if (!isRecord(rule) || !isScalar(rule.match) || typeof rule.tone !== 'string') continue
    rules.push({
      match: rule.match,
      tone: rule.tone,
      ...(typeof rule.label === 'string' ? { label: rule.label } : {}),
    })
  }
  return rules
}

function thresholdsOf(value: unknown): { low: number; mid: number } | undefined {
  if (!isRecord(value) || typeof value.low !== 'number' || typeof value.mid !== 'number') return undefined
  return { low: value.low, mid: value.mid }
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

function valueAt(row: Record<string, unknown>, pointer: string): unknown {
  if (!pointer.startsWith('/')) return readOwn(row, pointer)
  let current: unknown = row
  for (const segment of pointer.split('/').slice(1)) {
    if (!isRecord(current)) return undefined
    const name = decodeURIComponent(segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    if (UNSAFE.has(name)) return undefined
    current = readOwn(current, name)
  }
  return current
}
