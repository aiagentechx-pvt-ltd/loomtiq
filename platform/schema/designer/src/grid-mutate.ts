import { DRAFT_07, LIMITS, classifyDisplay } from '@loomtiq/schema-core'
import { offeredDisplays, schemaAt, type HostDisplayOffer } from './grid-view.js'
import { clone, isRecord } from './tree.js'
import type { GridDesignerDoc, JsonType } from './types.js'

export type GridEdit = { ok: true; doc: GridDesignerDoc } | { ok: false; message: string }

export const TAG_TONES = ['indigo', 'green', 'red', 'amber', 'blue', 'purple', 'teal', 'rose', 'neutral'] as const

const COLUMN_OPTIONS = new Set(['decimals', 'currency', 'dateStyle', 'tagFallback'])

export function blankGrid(id = 'grid'): GridDesignerDoc {
  return {
    dataSchema: {
      $schema: DRAFT_07,
      type: 'object',
      additionalProperties: false,
      properties: {},
      'x-loomtiq': { version: 1 },
    },
    gridLayout: {
      schemaVersion: 1,
      kind: 'grid',
      id,
      columns: [],
    },
  }
}

export function placeColumn(
  doc: GridDesignerDoc,
  pointer: string,
  virtuals: readonly { id: string; label: string; type?: JsonType }[] = [],
): GridEdit {
  const columns = readColumns(doc)
  if (!columns) return fail('Grid Layout columns are missing')
  if (columns.some((column) => column.pointer === pointer)) return fail('This column is already in the grid')
  const virtual =
    pointer === '$select'
      ? { id: '$select', label: 'Select' }
      : pointer === '$actions'
        ? { id: '$actions', label: 'Actions' }
        : virtuals.find((item) => item.id === pointer)
  const schema = pointer.startsWith('$') ? undefined : schemaAt(doc.dataSchema, pointer)
  if (!pointer.startsWith('$') && !schema) return fail('This column is not in the Data Schema')
  if (pointer.startsWith('$') && !virtual) return fail('This virtual column is not registered')
  const label = virtual?.label ?? readLabel(schema, pointer)
  if (label.length < 1 || label.length > LIMITS.maxLabelLength) return fail(`Label is longer than ${LIMITS.maxLabelLength} characters`)
  const display = schema && classifyDisplay('lookup', schema, new Set()) === undefined ? 'lookup' : undefined
  const column: Record<string, unknown> = { id: nextId(columns, pointer), pointer, label }
  if (display) column.display = display
  return writeColumns(doc, [...columns, column])
}

export function removeColumn(doc: GridDesignerDoc, id: string): GridEdit {
  const columns = readColumns(doc)
  if (!columns) return fail('Grid Layout columns are missing')
  const column = columns.find((item) => item.id === id)
  if (!column) return fail('This column is not in the grid')
  const card = doc.gridLayout.card
  if (isRecord(card) && cardUses(card, id)) return fail('Clear the card field that uses this column first')
  const written = writeColumns(
    doc,
    columns.filter((item) => item.id !== id),
  )
  if (!written.ok) return written
  const sort = doc.gridLayout.defaultSort
  if (!Array.isArray(sort)) return written
  const next = sort.filter((item) => !(isRecord(item) && item.pointer === column.pointer))
  if (next.length === sort.length) return written
  if (next.length === 0) delete written.doc.gridLayout.defaultSort
  else written.doc.gridLayout.defaultSort = next
  return written
}

export function shiftColumn(doc: GridDesignerDoc, id: string, direction: -1 | 1): GridEdit {
  const columns = readColumns(doc)
  if (!columns) return fail('Grid Layout columns are missing')
  const from = columns.findIndex((column) => column.id === id)
  if (from < 0) return fail('This column is not in the grid')
  const target = from + direction
  if (target < 0 || target >= columns.length) return fail('This column cannot move that way')
  const next = columns.slice()
  const removed = next.splice(from, 1)[0]
  if (!removed) return fail('This column is not in the grid')
  next.splice(target, 0, removed)
  return writeColumns(doc, next)
}

export function reorderColumns(doc: GridDesignerDoc, activeId: string, overId: string): GridEdit {
  const columns = readColumns(doc)
  if (!columns) return fail('Grid Layout columns are missing')
  const from = columns.findIndex((column) => column.id === activeId)
  const to = columns.findIndex((column) => column.id === overId)
  if (from < 0 || to < 0) return fail('This column is not in the grid')
  if (from === to) return { ok: true, doc }
  const next = columns.slice()
  const removed = next.splice(from, 1)[0]
  if (!removed) return fail('This column is not in the grid')
  next.splice(to, 0, removed)
  return writeColumns(doc, next)
}

export function setColumnLabelColumn(doc: GridDesignerDoc, id: string, labelColumn: string | undefined): GridEdit {
  const trimmed = labelColumn?.trim() ?? ''
  return patch(doc, id, (column) => {
    if (trimmed === '') delete column.labelColumn
    else column.labelColumn = trimmed
  })
}

export function setColumnLabel(doc: GridDesignerDoc, id: string, label: string): GridEdit {
  const trimmed = label.trim()
  if (trimmed.length < 1 || trimmed.length > LIMITS.maxLabelLength) return fail(`Label is longer than ${LIMITS.maxLabelLength} characters`)
  return patch(doc, id, (column) => {
    column.label = trimmed
  })
}

export function setColumnWidth(doc: GridDesignerDoc, id: string, width: number | undefined): GridEdit {
  if (width !== undefined && (!Number.isInteger(width) || width < 60 || width > 480)) {
    return fail('Width must be an integer from 60 to 480')
  }
  return patch(doc, id, (column) => {
    if (width === undefined) delete column.width
    else column.width = width
  })
}

export function setColumnPin(doc: GridDesignerDoc, id: string, pin: 'left' | undefined): GridEdit {
  return patch(doc, id, (column) => {
    if (pin === 'left') column.pin = 'left'
    else delete column.pin
  })
}

export function setColumnFlag(doc: GridDesignerDoc, id: string, key: 'hidden' | 'sortable' | 'filterable', value: boolean): GridEdit {
  return patch(doc, id, (column) => {
    if (value) column[key] = true
    else Reflect.deleteProperty(column, key)
  })
}

export function setColumnAlign(doc: GridDesignerDoc, id: string, align: 'start' | 'end' | undefined): GridEdit {
  return patch(doc, id, (column) => {
    if (align) column.align = align
    else delete column.align
  })
}

export function setColumnDisplay(
  doc: GridDesignerDoc,
  id: string,
  display: string | undefined,
  host: readonly HostDisplayOffer[] = [],
  virtualType?: JsonType,
): GridEdit {
  return patch(doc, id, (column) => {
    if (display === undefined || display === '') {
      delete column.display
      return undefined
    }
    const pointer = column.pointer
    if (pointer === '$select' || pointer === '$actions') {
      return pointer === '$select' ? 'Select has no display type' : 'Actions has no display type'
    }
    const schema = typeof pointer === 'string' && pointer.startsWith('/') ? schemaAt(doc.dataSchema, pointer) : synthetic(virtualType)
    if (typeof pointer === 'string' && pointer.startsWith('/') && !schema) return 'This column is not in the Data Schema'
    const choices = offeredDisplays(schema, host)
    if (!choices.includes(display)) {
      const issue = schema ? classifyDisplay(display, schema, new Set()) : undefined
      return issue?.message ?? `Display "${display}" does not apply to this field`
    }
    column.display = display
    return undefined
  })
}

export function setColumnOption(doc: GridDesignerDoc, id: string, key: string, value: unknown): GridEdit {
  if (!COLUMN_OPTIONS.has(key)) return fail('This option is not a Grid Layout column key')
  const checked = checkOption(key, value)
  if (checked !== true) return fail(checked)
  return patch(doc, id, (column) => {
    if (value === undefined || value === '') Reflect.deleteProperty(column, key)
    else column[key] = value
  })
}

export function setThresholds(doc: GridDesignerDoc, id: string, value: { low: number; mid: number } | undefined): GridEdit {
  if (value && !(typeof value.low === 'number' && typeof value.mid === 'number' && value.low < value.mid)) {
    return fail('thresholds.low must be less than thresholds.mid')
  }
  return patch(doc, id, (column) => {
    if (!value) delete column.thresholds
    else column.thresholds = { low: value.low, mid: value.mid }
  })
}

export function addTagRule(
  doc: GridDesignerDoc,
  id: string,
  rule: { match: string | number | boolean; tone: string; label?: string },
): GridEdit {
  if (!isScalar(rule.match) || (typeof rule.match === 'string' && rule.match.trim() === '')) return fail('A colour rule needs a value')
  if (!TAG_TONES.includes(rule.tone as (typeof TAG_TONES)[number])) return fail('Tone must be one of the closed list')
  if (rule.label !== undefined && (rule.label.length < 1 || rule.label.length > LIMITS.maxLabelLength)) {
    return fail(`Label is longer than ${LIMITS.maxLabelLength} characters`)
  }
  return patch(doc, id, (column) => {
    const rules = Array.isArray(column.tagRules) ? column.tagRules.slice() : []
    if (rules.length >= LIMITS.maxTagRules) return `Colour rules are limited to ${LIMITS.maxTagRules}`
    const next: Record<string, unknown> = { match: rule.match, tone: rule.tone }
    if (rule.label) next.label = rule.label
    rules.push(next)
    column.tagRules = rules
    return undefined
  })
}

export function removeTagRule(doc: GridDesignerDoc, id: string, index: number): GridEdit {
  return patch(doc, id, (column) => {
    if (!Array.isArray(column.tagRules) || index < 0 || index >= column.tagRules.length) return 'This colour rule is not on the column'
    const rules = column.tagRules.slice()
    rules.splice(index, 1)
    column.tagRules = rules
    return undefined
  })
}

export function setRowKey(doc: GridDesignerDoc, pointer: string | undefined): GridEdit {
  if (pointer !== undefined && !schemaAt(doc.dataSchema, pointer)) return fail('This row key is not in the Data Schema')
  const next = clone(doc)
  if (!isRecord(next.gridLayout)) return fail('Grid Layout must be an object')
  if (pointer) next.gridLayout.rowKey = pointer
  else delete next.gridLayout.rowKey
  return { ok: true, doc: next }
}

export function setCard(
  doc: GridDesignerDoc,
  card: { title: string; subtitle?: string; fields: string[] } | undefined,
): GridEdit {
  const columns = readColumns(doc)
  if (!columns) return fail('Grid Layout columns are missing')
  const ids = new Set(columns.map((column) => column.id))
  if (card) {
    if (!ids.has(card.title)) return fail('This card field is not a column')
    if (card.subtitle && !ids.has(card.subtitle)) return fail('This card field is not a column')
    if (card.fields.length > 6) return fail('Card fields are limited to 6')
    if (card.fields.some((id) => !ids.has(id))) return fail('This card field is not a column')
  }
  const next = clone(doc)
  if (!isRecord(next.gridLayout)) return fail('Grid Layout must be an object')
  if (!card) delete next.gridLayout.card
  else {
    const written: Record<string, unknown> = { title: card.title, fields: card.fields }
    if (card.subtitle) written.subtitle = card.subtitle
    next.gridLayout.card = written
  }
  return { ok: true, doc: next }
}

function synthetic(type: JsonType | undefined): Record<string, unknown> | undefined {
  if (!type) return { type: 'string' }
  return { type }
}

function checkOption(key: string, value: unknown): true | string {
  if (value === undefined || value === '') return true
  if (key === 'decimals') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return 'Decimals must be a whole number from 0'
    return true
  }
  if (key === 'currency') {
    if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) return 'Currency must be a 3-letter ISO code'
    return true
  }
  if (key === 'dateStyle') {
    if (value !== 'medium' && value !== 'iso' && value !== 'dmy') return 'Date style must be medium, iso, or dmy'
    return true
  }
  if (key === 'tagFallback') {
    if (value !== 'auto' && !TAG_TONES.includes(value as (typeof TAG_TONES)[number])) return 'Tone must be one of the closed list'
    return true
  }
  return 'This option is not a Grid Layout column key'
}

function readLabel(schema: Record<string, unknown> | undefined, pointer: string): string {
  if (schema && typeof schema.title === 'string' && schema.title.trim() !== '') return schema.title.trim()
  const segment = pointer.split('/').filter((part) => part.length > 0 && part !== '*').at(-1) ?? pointer
  return segment.replace(/^\$/, '')
}

function nextId(columns: readonly Record<string, unknown>[], pointer: string): string {
  const used = new Set(columns.map((column) => column.id).filter((id): id is string => typeof id === 'string'))
  const raw = pointer
    .replace(/^\//, '')
    .replace(/^\$/, '')
    .replace(/\//g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
  const base = (`c_${raw}`.slice(0, 78) || 'c_col')
  let id = base
  let n = 2
  while (used.has(id)) {
    const suffix = `_${n}`
    id = `${base.slice(0, 80 - suffix.length)}${suffix}`
    n += 1
  }
  return id
}

function cardUses(card: Record<string, unknown>, id: string): boolean {
  if (card.title === id || card.subtitle === id) return true
  return Array.isArray(card.fields) && card.fields.includes(id)
}

function readColumns(doc: GridDesignerDoc): Record<string, unknown>[] | undefined {
  if (!isRecord(doc.gridLayout) || !Array.isArray(doc.gridLayout.columns)) return undefined
  const columns: Record<string, unknown>[] = []
  for (const column of doc.gridLayout.columns) {
    if (!isRecord(column)) return undefined
    columns.push(column)
  }
  return columns
}

function writeColumns(doc: GridDesignerDoc, columns: Record<string, unknown>[]): GridEdit {
  const next = clone(doc)
  if (!isRecord(next.gridLayout)) return fail('Grid Layout must be an object')
  next.gridLayout.columns = clone(columns)
  return { ok: true, doc: next }
}

function patch(doc: GridDesignerDoc, id: string, edit: (column: Record<string, unknown>) => string | undefined): GridEdit {
  const columns = readColumns(doc)
  if (!columns) return fail('Grid Layout columns are missing')
  const next = clone(doc)
  if (!isRecord(next.gridLayout) || !Array.isArray(next.gridLayout.columns)) return fail('Grid Layout columns are missing')
  const cloned = next.gridLayout.columns.filter(isRecord)
  const column = cloned.find((item) => item.id === id)
  if (!column) return fail('This column is not in the grid')
  const message = edit(column)
  if (message) return fail(message)
  next.gridLayout.columns = cloned
  return { ok: true, doc: next }
}

function fail(message: string): GridEdit {
  return { ok: false, message }
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}
