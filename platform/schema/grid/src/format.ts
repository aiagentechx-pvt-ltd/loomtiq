import { compareDecimal, formatDecimal } from '@loomtiq/decimal'
import { currencyDecimals, formatMoney as formatMoneyAmount, money } from '@loomtiq/money'
import { decimalPlaces, getByPointer, isDecimalGrammar, isDecimalText } from '@loomtiq/schema-core'
import type { ColumnModel } from './columns.js'
import { countAt, countLabel } from './count.js'
import { safeHttpUrl } from './link.js'
import { LOOKUP_FAILED, LOOKUP_UNCONFIGURED } from './lookup.js'
import { autoTone, knownTone, type TagTone } from './tone.js'

/** A virtual column with no host resolver. Not a value read off the row. */
export const UNRESOLVED_VIRTUAL = Symbol('lmtq-unresolved-virtual')

export const EMPTY = '\u2013'

export interface PresentOptions {
  locale?: string
  toneFor?: (value: string) => string | undefined
  resolveVirtual?: (pointer: string, row: Record<string, unknown>) => unknown
  /** `undefined` is still loading. `null` was looked up and is missing. `LOOKUP_FAILED` is a network error. */
  lookupText?: (pointer: string, key: string) => string | null | typeof LOOKUP_FAILED | typeof LOOKUP_UNCONFIGURED | undefined
}

export interface TagChip {
  text: string
  tone: TagTone
}

export type CellView =
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; text: string }
  | { kind: 'tags'; chips: TagChip[]; extra: number }
  | { kind: 'badge'; text: string; tone: TagTone }
  | { kind: 'currency'; text: string }
  | { kind: 'date'; text: string }
  | { kind: 'confidence'; text: string; ratio: number; level: 'low' | 'mid' | 'high' }
  | { kind: 'confidence-warn'; text: string }
  | { kind: 'link'; text: string; href: string | null }
  | { kind: 'count'; text: string }
  | { kind: 'lookup'; text: string; state: 'loading' | 'found' | 'missing' | 'error' | 'unconfigured' }
  | { kind: 'invalid'; text: string }
  | { kind: 'unknown'; text: string; display: string }

const numberFormats = new Map<string, Intl.NumberFormat>()
const mediumDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
})

export function rawValue(
  row: Record<string, unknown>,
  model: ColumnModel,
  resolveVirtual?: (pointer: string, row: Record<string, unknown>) => unknown,
): unknown {
  if (model.kind === 'select' || model.kind === 'actions') return undefined
  if (model.kind === 'virtual') {
    if (!resolveVirtual) return UNRESOLVED_VIRTUAL
    return resolveVirtual(model.pointer, row)
  }
  const hit = getByPointer(row, model.pointer)
  return hit.found ? hit.value : undefined
}

export function sortValue(
  row: Record<string, unknown>,
  model: ColumnModel,
  resolveVirtual?: (pointer: string, row: Record<string, unknown>) => unknown,
): unknown {
  if (model.display === 'count') return countAt(row, model.pointer)
  return rawValue(row, model, resolveVirtual)
}

const viewCache = new WeakMap<Record<string, unknown>, Map<string, CellView>>()
const fnStamps = new WeakMap<object, number>()
let fnSerial = 0

function fnStamp(fn: object | undefined): string {
  if (!fn) return ''
  let id = fnStamps.get(fn)
  if (id === undefined) {
    fnSerial += 1
    id = fnSerial
    fnStamps.set(fn, id)
  }
  return String(id)
}

function viewCacheKey(model: ColumnModel, options: PresentOptions): string {
  return [
    model.id,
    model.pointer,
    model.kind,
    model.display,
    model.dateStyle ?? '',
    model.currency ?? '',
    model.currencyPointer ?? '',
    model.decimals ?? '',
    model.decimal ? `${model.decimal.kind}:${model.decimal.scale}:${model.decimal.signed}` : '',
    model.tagFallback,
    model.thresholds.low,
    model.thresholds.mid,
    JSON.stringify(model.tagRules),
    options.locale ?? '',
    fnStamp(options.toneFor),
    fnStamp(options.resolveVirtual),
  ].join('\u0000')
}

export function presentCell(row: Record<string, unknown>, model: ColumnModel, options: PresentOptions = {}): CellView {
  if (model.display === 'lookup' || model.kind === 'select') return renderCell(row, model, options)
  let cached = viewCache.get(row)
  const key = viewCacheKey(model, options)
  const hit = cached?.get(key)
  if (hit) return hit
  const view = renderCell(row, model, options)
  if (!cached) {
    cached = new Map()
    viewCache.set(row, cached)
  }
  cached.set(key, view)
  return view
}

function renderCell(row: Record<string, unknown>, model: ColumnModel, options: PresentOptions): CellView {
  if (model.kind === 'select' || model.kind === 'actions') return { kind: 'empty' }
  if (model.display === 'count') {
    const count = countAt(row, model.pointer)
    if (count === null) return { kind: 'count', text: EMPTY }
    return { kind: 'count', text: countLabel(count, model.label) }
  }
  const value = rawValue(row, model, options.resolveVirtual)
  if (value === UNRESOLVED_VIRTUAL) return { kind: 'invalid', text: 'No resolver for this column' }
  if (value == null || value === '') return { kind: 'empty' }
  switch (model.display) {
    case 'number':
      if (model.decimal) return formatDecimalCell(value, model.decimal, options.locale)
      return typeof value === 'number'
        ? { kind: 'number', text: formatNumber(value, options.locale, model.decimals) }
        : { kind: 'text', text: scalarText(value) }
    case 'currency':
      return formatMoney(value, row, model, options.locale)
    case 'date':
      return { kind: 'date', text: formatDate(value, model.dateStyle ?? 'medium') }
    case 'confidence':
      return formatConfidence(value, model.thresholds)
    case 'link':
      return typeof value === 'string'
        ? { kind: 'link', text: value, href: safeHttpUrl(value) }
        : { kind: 'text', text: scalarText(value) }
    case 'tag':
    case 'tags':
      return formatTags(value, model, options.toneFor)
    case 'badge':
      return formatBadge(value, model, options.toneFor)
    case 'lookup':
      return formatLookup(value, model, options.lookupText)
    case 'text':
      return textView(value)
    default:
      return { kind: 'unknown', text: scalarText(value) || EMPTY, display: model.display }
  }
}

export function plainText(view: CellView): string {
  switch (view.kind) {
    case 'empty':
      return EMPTY
    case 'tags': {
      const parts = view.chips.map((chip) => chip.text)
      if (view.extra > 0) parts.push(`+${view.extra}`)
      return parts.join(' ')
    }
    case 'confidence-warn':
      return `${view.text} out of range`
    case 'lookup':
      if (view.state === 'missing') return `${view.text} not found`
      if (view.state === 'error') return `${view.text} couldn't load the label`
      if (view.state === 'unconfigured') return 'Lookup not configured'
      return view.text
    case 'invalid':
      return view.text
    case 'unknown':
      return `${view.text} display ${view.display} not available`
    default:
      return view.text
  }
}

const textOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

export function compareValues(left: unknown, right: unknown): number {
  const emptyLeft = left == null || left === ''
  const emptyRight = right == null || right === ''
  if (emptyLeft && emptyRight) return 0
  if (emptyLeft) return 1
  if (emptyRight) return -1
  if (typeof left === 'number' && typeof right === 'number') return left - right
  if (typeof left === 'string' && typeof right === 'string' && isDecimalGrammar(left) && isDecimalGrammar(right)) {
    return compareDecimal(left, right)
  }
  if (typeof left === 'boolean' && typeof right === 'boolean') return Number(left) - Number(right)
  return textOrder.compare(String(left), String(right))
}

const sortKeys = new WeakMap<Record<string, unknown>, Map<string, unknown>>()

function sortCacheKey(model: ColumnModel, resolveVirtual: PresentOptions['resolveVirtual']): string {
  return [model.id, model.pointer, model.kind, model.display, fnStamp(resolveVirtual)].join('\u0000')
}

/** Each row/column sort key is extracted once. The key includes the column model, not only its id. */
export function cachedSortValue(
  row: Record<string, unknown>,
  model: ColumnModel,
  resolveVirtual?: PresentOptions['resolveVirtual'],
): unknown {
  let byColumn = sortKeys.get(row)
  if (!byColumn) {
    byColumn = new Map()
    sortKeys.set(row, byColumn)
  }
  const key = sortCacheKey(model, resolveVirtual)
  if (byColumn.has(key)) return byColumn.get(key)
  const value = sortValue(row, model, resolveVirtual)
  byColumn.set(key, value)
  return value
}

function textView(value: unknown): CellView {
  const text = scalarText(value)
  if (!text) return { kind: 'empty' }
  return { kind: 'text', text }
}

function formatTags(value: unknown, model: ColumnModel, toneFor: PresentOptions['toneFor']): CellView {
  const items = Array.isArray(value) ? value : [value]
  const chips: TagChip[] = []
  for (const item of items) {
    if (item == null || (typeof item === 'string' && item.trim() === '')) continue
    const text = chipText(item, model)
    const tone = toneOf(item, model, toneFor)
    if (!tone) continue
    chips.push({ text, tone })
  }
  if (chips.length === 0) return { kind: 'empty' }
  return { kind: 'tags', chips: chips.slice(0, 3), extra: Math.max(0, chips.length - 3) }
}

function formatBadge(value: unknown, model: ColumnModel, toneFor: PresentOptions['toneFor']): CellView {
  const text = chipText(value, model)
  const tone = toneOf(value, model, toneFor)
  if (!text || !tone) return { kind: 'empty' }
  return { kind: 'badge', text, tone }
}

function toneOf(value: unknown, model: ColumnModel, toneFor: PresentOptions['toneFor']): TagTone | null {
  const text = scalarText(value)
  if (!text) return null
  const host = knownTone(toneFor?.(text))
  if (host) return host
  const folded = text.trim().toLowerCase()
  for (const rule of model.tagRules) {
    if (String(rule.match).trim().toLowerCase() === folded) return rule.tone
  }
  if (model.tagFallback === 'auto') return autoTone(text)
  return model.tagFallback
}

function chipText(value: unknown, model: ColumnModel): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  const text = scalarText(value)
  const folded = text.trim().toLowerCase()
  for (const rule of model.tagRules) {
    if (rule.label && String(rule.match).trim().toLowerCase() === folded) return rule.label
  }
  return text
}

function formatLookup(value: unknown, model: ColumnModel, lookupText: PresentOptions['lookupText']): CellView {
  const key = scalarText(value)
  if (!lookupText || !model.lookup?.labelColumn) return { kind: 'lookup', text: 'Lookup not configured', state: 'unconfigured' }
  const label = lookupText(model.pointer, key)
  if (label === undefined) return { kind: 'lookup', text: key, state: 'loading' }
  if (label === LOOKUP_UNCONFIGURED) return { kind: 'lookup', text: 'Lookup not configured', state: 'unconfigured' }
  if (label === LOOKUP_FAILED) return { kind: 'lookup', text: key, state: 'error' }
  if (label === null || label === '') return { kind: 'lookup', text: key, state: 'missing' }
  return { kind: 'lookup', text: label, state: 'found' }
}

function formatConfidence(value: unknown, thresholds: { low: number; mid: number }): CellView {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    return { kind: 'confidence-warn', text: scalarText(value) || EMPTY }
  }
  const level = value < thresholds.low ? 'low' : value < thresholds.mid ? 'mid' : 'high'
  return { kind: 'confidence', text: `${Math.round(value * 100)}%`, ratio: value, level }
}

const NOT_DECIMAL = 'Amount is not a decimal string'

function decimalText(value: unknown, decimal: NonNullable<ColumnModel['decimal']>): string | undefined {
  return typeof value === 'string' && isDecimalText(value, decimal.scale, decimal.signed) ? value : undefined
}

function formatDecimalCell(value: unknown, decimal: NonNullable<ColumnModel['decimal']>, locale: string | undefined): CellView {
  const text = decimalText(value, decimal)
  if (text === undefined) return { kind: 'invalid', text: 'Value is not a decimal string' }
  return { kind: 'number', text: formatDecimal(text, locale ?? 'en', decimal.scale) }
}

function formatMoney(value: unknown, row: Record<string, unknown>, model: ColumnModel, locale: string | undefined): CellView {
  if (!model.decimal) return { kind: 'invalid', text: 'Currency needs a money field' }
  const amount = decimalText(value, model.decimal)
  if (amount === undefined) return { kind: 'invalid', text: NOT_DECIMAL }
  const code = resolveCurrency(row, model)
  if (code.status !== 'ok') return { kind: 'invalid', text: code.message }
  const loc = locale ?? 'en'
  try {
    // An amount with more places than the currency (a unit price at scale 4) keeps every place.
    if (decimalPlaces(amount) > currencyDecimals(code.code)) {
      return { kind: 'currency', text: `${code.code} ${formatDecimal(amount, loc, model.decimal.scale)}` }
    }
    return { kind: 'currency', text: formatMoneyAmount(money(amount, code.code), loc) }
  } catch {
    return { kind: 'invalid', text: 'Unknown currency code' }
  }
}

function resolveCurrency(
  row: Record<string, unknown>,
  model: ColumnModel,
): { status: 'ok'; code: string } | { status: 'invalid'; message: string } {
  if (model.currencyPointer) {
    const hit = getByPointer(row, model.currencyPointer)
    if (!hit.found || hit.value == null || hit.value === '') return { status: 'invalid', message: 'Missing currency code' }
    if (typeof hit.value === 'string' && /^[A-Z]{3}$/.test(hit.value)) return { status: 'ok', code: hit.value }
    return { status: 'invalid', message: 'Invalid currency code' }
  }
  if (!model.currency) return { status: 'invalid', message: 'Missing currency code' }
  if (!/^[A-Z]{3}$/.test(model.currency)) return { status: 'invalid', message: 'Invalid currency code' }
  return { status: 'ok', code: model.currency }
}

function formatDate(value: unknown, style: 'medium' | 'iso' | 'dmy'): string {
  if (typeof value !== 'string' || value.length === 0) return scalarText(value) || EMPTY
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (dateOnly) {
    if (style === 'iso') return `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`
    if (style === 'dmy') return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    return mediumDate.format(new Date(Date.UTC(year, month - 1, day)))
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  if (style === 'iso') return isoLocal(parsed)
  if (style === 'dmy') {
    const day = String(parsed.getDate()).padStart(2, '0')
    const month = String(parsed.getMonth() + 1).padStart(2, '0')
    const zone = dateTimeFormat.formatToParts(parsed).find((part) => part.type === 'timeZoneName')?.value ?? ''
    return `${day}/${month}/${parsed.getFullYear()} ${timeOf(parsed)} ${zone}`.trim()
  }
  return dateTimeFormat.format(parsed)
}

function isoLocal(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const zone = dateTimeFormat.formatToParts(date).find((part) => part.type === 'timeZoneName')?.value ?? ''
  return `${year}-${month}-${day} ${timeOf(date)} ${zone}`.trim()
}

function timeOf(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function formatNumber(value: number, locale: string | undefined, decimals: number | undefined): string {
  return numberFormat(locale, decimals).format(value)
}

function numberFormat(locale: string | undefined, decimals: number | undefined): Intl.NumberFormat {
  const key = `${locale ?? ''}|${decimals ?? ''}`
  const cached = numberFormats.get(key)
  if (cached) return cached
  const created = new Intl.NumberFormat(locale, {
    useGrouping: true,
    ...(decimals === undefined ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  })
  numberFormats.set(key, created)
  return created
}

function scalarText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  return ''
}
