import { decimalSpecOf, type DecimalSpec, type GridLayout } from '@loomtiq/schema-core'
import type { TagTone } from './tone.js'

export interface TagRuleModel {
  match: string | number | boolean
  tone: TagTone
  label?: string
}

export interface ColumnModel {
  id: string
  pointer: string
  label: string
  width: number
  pin: 'left' | null
  hidden: boolean
  align: 'start' | 'end'
  sortable: boolean
  filterable: boolean
  display: string
  kind: 'select' | 'virtual' | 'field' | 'actions'
  tagRules: TagRuleModel[]
  tagFallback: TagTone | 'auto'
  currency?: string
  currencyPointer?: string
  dateStyle?: 'medium' | 'iso' | 'dmy'
  thresholds: { low: number; mid: number }
  decimals?: number
  /** Set when the field is a money or decimal string. `scale` is the number of decimal places. */
  decimal?: Pick<DecimalSpec, 'kind' | 'scale' | 'signed'>
  /**
   * Source and value column come from the Data Schema.
   * `labelColumn` comes only from the Grid Layout column.
   * Without it, the cell stays "Lookup not configured".
   */
  lookup?: { source: string; valueColumn: string; labelColumn?: string }
}

const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

export const ACTIONS_POINTER = '$actions'

export function trailingActionsColumn(): ColumnModel {
  return {
    id: 'lmtq-actions',
    pointer: ACTIONS_POINTER,
    label: 'Actions',
    width: 220,
    pin: null,
    hidden: false,
    align: 'start',
    sortable: false,
    filterable: false,
    display: 'actions',
    kind: 'actions',
    tagRules: [],
    tagFallback: 'neutral',
    thresholds: { low: 0.7, mid: 0.85 },
  }
}

export function buildColumns(layout: GridLayout, dataSchema: Record<string, unknown>): ColumnModel[] {
  return layout.columns.map((column) => {
    const schema = column.pointer.startsWith('$') ? undefined : schemaAt(dataSchema, column.pointer)
    const display =
      column.pointer === '$select' ? 'select' : column.pointer === ACTIONS_POINTER ? 'actions' : (column.display ?? inferDisplay(schema))
    const kind =
      column.pointer === '$select' ? 'select' : column.pointer === ACTIONS_POINTER ? 'actions' : column.pointer.startsWith('$') ? 'virtual' : 'field'
    const money = readMoney(schema)
    const lookup = readLookup(schema, column.labelColumn)
    const width = column.pointer === '$select' ? (column.width ?? 64) : column.pointer === ACTIONS_POINTER ? (column.width ?? 220) : (column.width ?? 160)
    return {
      id: column.id,
      pointer: column.pointer,
      label: column.label ?? (column.pointer === ACTIONS_POINTER ? 'Actions' : readTitle(schema) ?? pointerLabel(column.pointer)),
      width,
      pin: column.pin === 'left' ? 'left' : null,
      hidden: column.hidden === true,
      align: column.align ?? (display === 'number' || display === 'currency' ? 'end' : 'start'),
      sortable: column.sortable === true,
      filterable: column.filterable === true,
      display,
      kind,
      tagRules: (column.tagRules ?? []).map((rule) => ({ match: rule.match, tone: rule.tone, label: rule.label })),
      tagFallback: column.tagFallback ?? 'neutral',
      currency: column.currency ?? money.currency,
      currencyPointer: money.currencyPointer,
      dateStyle: column.dateStyle,
      thresholds: column.thresholds ?? { low: 0.7, mid: 0.85 },
      decimals: column.decimals,
      decimal: money.decimal,
      lookup,
    }
  })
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
    if (UNSAFE.has(segment) || !isRecord(current.properties) || !Object.hasOwn(current.properties, segment)) return undefined
    const descriptor = Object.getOwnPropertyDescriptor(current.properties, segment)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return undefined
    current = descriptor.value
  }
  return isRecord(current) ? current : undefined
}

function inferDisplay(schema: Record<string, unknown> | undefined): string {
  if (!schema) return 'text'
  const decimal = decimalSpecOf(schema)
  if (decimal) return decimal.kind === 'money' ? 'currency' : 'number'
  const type = primaryType(schema)
  if (type === 'array') return 'count'
  if (type === 'boolean') return 'badge'
  if (type === 'number' || type === 'integer') return 'number'
  if (type === 'string' && (schema.format === 'date' || schema.format === 'date-time')) return 'date'
  if (type === 'string' && Array.isArray(schema.enum)) return 'tag'
  if (readLookup(schema)) return 'lookup'
  return 'text'
}

function primaryType(schema: Record<string, unknown>): string | undefined {
  const type = schema.type
  if (typeof type === 'string') return type
  if (Array.isArray(type)) {
    const concrete = type.find((item) => item !== 'null' && typeof item === 'string')
    return typeof concrete === 'string' ? concrete : undefined
  }
  return undefined
}

function readTitle(schema: Record<string, unknown> | undefined): string | undefined {
  if (schema && typeof schema.title === 'string' && schema.title.length > 0) return schema.title
  return undefined
}

function readMoney(schema: Record<string, unknown> | undefined): {
  currency?: string
  currencyPointer?: string
  decimal?: Pick<DecimalSpec, 'kind' | 'scale' | 'signed'>
} {
  if (!schema || !isRecord(schema['x-loomtiq'])) return {}
  const extension = schema['x-loomtiq']
  const spec = decimalSpecOf(schema)
  return {
    decimal: spec ? { kind: spec.kind, scale: spec.scale, signed: spec.signed } : undefined,
    currency: typeof extension.currency === 'string' ? extension.currency : undefined,
    currencyPointer: typeof extension.currencyPointer === 'string' ? extension.currencyPointer : undefined,
  }
}

function readLookup(
  schema: Record<string, unknown> | undefined,
  labelColumn?: string,
): { source: string; valueColumn: string; labelColumn?: string } | undefined {
  if (!schema || !isRecord(schema['x-loomtiq']) || !isRecord(schema['x-loomtiq'].lookup)) return undefined
  const lookup = schema['x-loomtiq'].lookup
  if (typeof lookup.source !== 'string' || typeof lookup.valueColumn !== 'string') return undefined
  if (typeof labelColumn === 'string' && labelColumn.length > 0) {
    return { source: lookup.source, valueColumn: lookup.valueColumn, labelColumn }
  }
  return { source: lookup.source, valueColumn: lookup.valueColumn }
}

function pointerLabel(pointer: string): string {
  const segment = pointer.split('/').filter((part) => part && part !== '*').at(-1) ?? pointer
  return segment.replace(/^\$/, '')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
