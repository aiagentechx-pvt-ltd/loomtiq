import { describe, expect, it } from 'vitest'
import type { ColumnModel } from '../src/columns.js'
import { compareValues, EMPTY, plainText, presentCell, sortValue, type CellView } from '../src/format.js'
import { LOOKUP_FAILED, LOOKUP_UNCONFIGURED } from '../src/lookup.js'

const MONEY = { kind: 'money', scale: 2, signed: true } as const
const PRICE = { kind: 'money', scale: 4, signed: true } as const
const QUANTITY = { kind: 'decimal', scale: 3, signed: false } as const

function column(overrides: Partial<ColumnModel>): ColumnModel {
  return {
    id: 'c',
    pointer: '/value',
    label: 'Value',
    width: 120,
    pin: null,
    hidden: false,
    align: 'start',
    sortable: false,
    filterable: false,
    display: 'text',
    kind: 'field',
    tagRules: [],
    tagFallback: 'neutral',
    thresholds: { low: 0.7, mid: 0.85 },
    ...overrides,
  }
}

/** A fresh row per call, so the per-row presentation cache never answers for a different case. */
function show(value: unknown, overrides: Partial<ColumnModel>, locale = 'en-GB'): CellView {
  return presentCell({ value }, column(overrides), { locale })
}

describe('decimal and money cells', () => {
  it('formats a decimal quantity from its string and rejects a JavaScript number', () => {
    expect(show('1234.500', { display: 'number', decimal: QUANTITY })).toEqual({ kind: 'number', text: '1,234.500' })
    expect(show(1234.5, { display: 'number', decimal: QUANTITY })).toEqual({ kind: 'invalid', text: 'Value is not a decimal string' })
    expect(show('1.2345', { display: 'number', decimal: QUANTITY })).toEqual({ kind: 'invalid', text: 'Value is not a decimal string' })
    expect(show('-1.000', { display: 'number', decimal: QUANTITY })).toEqual({ kind: 'invalid', text: 'Value is not a decimal string' })
  })

  it('keeps every place of a price whose scale is larger than the currency', () => {
    expect(show('12.3456', { display: 'currency', currency: 'USD', decimal: PRICE })).toEqual({ kind: 'currency', text: 'USD 12.3456' })
    expect(show('12.30', { display: 'currency', currency: 'USD', decimal: MONEY })).toEqual({ kind: 'currency', text: 'US$12.30' })
  })

  it('shows an error for currency without a money field or with a code outside the money table', () => {
    expect(show('12.30', { display: 'currency', currency: 'USD' })).toEqual({ kind: 'invalid', text: 'Currency needs a money field' })
    expect(show('12.30', { display: 'currency', currency: 'QQQ', decimal: MONEY })).toEqual({ kind: 'invalid', text: 'Unknown currency code' })
  })

  it('reads the currency from the row and rejects a malformed code there', () => {
    const model = column({ display: 'currency', currencyPointer: '/code', decimal: MONEY })
    expect(presentCell({ value: '5.00', code: 'EUR' }, model, { locale: 'en-GB' })).toEqual({ kind: 'currency', text: '€5.00' })
    expect(presentCell({ value: '5.00', code: 'eur' }, model, { locale: 'en-GB' })).toEqual({ kind: 'invalid', text: 'Invalid currency code' })
    expect(presentCell({ value: '5.00', code: '' }, model, { locale: 'en-GB' })).toEqual({ kind: 'invalid', text: 'Missing currency code' })
  })

  it('formats a plain number with fixed places and shows a non-number as text', () => {
    expect(show(1234.5, { display: 'number', decimals: 2 })).toEqual({ kind: 'number', text: '1,234.50' })
    expect(show(9.5, { display: 'number', decimals: 2 })).toEqual({ kind: 'number', text: '9.50' })
    expect(show('n/a', { display: 'number' })).toEqual({ kind: 'text', text: 'n/a' })
  })
})

describe('dates', () => {
  it('formats a business date in each style without shifting the day', () => {
    expect(show('2026-03-09', { display: 'date', dateStyle: 'iso' })).toEqual({ kind: 'date', text: '2026-03-09' })
    expect(show('2026-03-09', { display: 'date', dateStyle: 'dmy' })).toEqual({ kind: 'date', text: '09/03/2026' })
    expect(show('2026-03-09', { display: 'date' })).toEqual({ kind: 'date', text: '9 Mar 2026' })
  })

  it('formats an instant in the viewer zone and leaves an unreadable value as written', () => {
    const dmy = show('2026-03-09T10:15:00Z', { display: 'date', dateStyle: 'dmy' })
    expect(dmy.kind).toBe('date')
    if (dmy.kind === 'date') expect(dmy.text).toMatch(/^\d{2}\/\d{2}\/2026 \d{2}:\d{2} \S+$/)
    expect(show('2026-03-09T10:15:00Z', { display: 'date', dateStyle: 'medium' })).toEqual({ kind: 'date', text: expect.stringMatching(/^\d{1,2} Mar 2026, \d{2}:\d{2} \S+$/) })
    expect(show('next Tuesday', { display: 'date' })).toEqual({ kind: 'date', text: 'next Tuesday' })
    expect(show(20260309, { display: 'date' })).toEqual({ kind: 'date', text: '20260309' })
    expect(show(true, { display: 'date' })).toEqual({ kind: 'date', text: 'true' })
  })
})

describe('tags, badges, links, and other displays', () => {
  it('labels a boolean badge and applies a label rule', () => {
    expect(show(true, { display: 'badge' })).toEqual({ kind: 'badge', text: 'Yes', tone: 'neutral' })
    expect(show(false, { display: 'badge' })).toEqual({ kind: 'badge', text: 'No', tone: 'neutral' })
    const rules = [{ match: 'open', tone: 'green' as const, label: 'Open order' }]
    expect(show(' OPEN ', { display: 'badge', tagRules: rules })).toEqual({ kind: 'badge', text: 'Open order', tone: 'green' })
    expect(show({}, { display: 'badge' })).toEqual({ kind: 'empty' })
  })

  it('prefers a known host tone and ignores an unknown one', () => {
    const model = column({ display: 'tag', tagFallback: 'neutral' })
    expect(presentCell({ value: 'late' }, model, { toneFor: () => 'red' })).toMatchObject({ chips: [{ text: 'late', tone: 'red' }] })
    expect(presentCell({ value: 'late' }, model, { toneFor: () => 'sparkly' })).toMatchObject({ chips: [{ text: 'late', tone: 'neutral' }] })
    expect(presentCell({ value: [{}, 'ok'] }, model)).toMatchObject({ kind: 'tags', chips: [{ text: 'ok' }], extra: 0 })
  })

  it('links only a string and shows anything else as text', () => {
    expect(show('https://example.com/a', { display: 'link' })).toEqual({ kind: 'link', text: 'https://example.com/a', href: 'https://example.com/a' })
    expect(show(42, { display: 'link' })).toEqual({ kind: 'text', text: '42' })
  })

  it('names an unknown display and does not paint an object as text', () => {
    expect(show('x', { display: 'sparkline' })).toEqual({ kind: 'unknown', text: 'x', display: 'sparkline' })
    expect(show({ nested: true }, { display: 'sparkline' })).toEqual({ kind: 'unknown', text: EMPTY, display: 'sparkline' })
    expect(show({ nested: true }, { display: 'text' })).toEqual({ kind: 'empty' })
    expect(show(10n, { display: 'text' })).toEqual({ kind: 'text', text: '10' })
    expect(show('', { display: 'text' })).toEqual({ kind: 'empty' })
  })

  it('warns on a confidence that is not a number', () => {
    expect(show('high', { display: 'confidence' })).toEqual({ kind: 'confidence-warn', text: 'high' })
    expect(show({}, { display: 'confidence' })).toEqual({ kind: 'confidence-warn', text: EMPTY })
    expect(show(0.5, { display: 'confidence' })).toMatchObject({ kind: 'confidence', text: '50%', level: 'low' })
    expect(show(0.8, { display: 'confidence' })).toMatchObject({ level: 'mid' })
  })

  it('counts items, and shows a dash when the value is not a list', () => {
    expect(show([1, 2], { display: 'count', label: 'Lines' })).toEqual({ kind: 'count', text: '2 lines' })
    expect(show('three', { display: 'count', label: 'Lines' })).toEqual({ kind: 'count', text: EMPTY })
    expect(sortValue({ value: [1, 2, 3] }, column({ display: 'count' }))).toBe(3)
  })

  it('leaves the select and actions columns empty', () => {
    expect(show('x', { kind: 'select', pointer: '$select', display: 'select' })).toEqual({ kind: 'empty' })
    expect(show('x', { kind: 'actions', pointer: '$actions', display: 'actions' })).toEqual({ kind: 'empty' })
    expect(sortValue({ value: 'x' }, column({ kind: 'actions', display: 'actions' }))).toBeUndefined()
  })

  it('looks up a label and reports each lookup state', () => {
    const lookup = { source: 'dataset:suppliers', valueColumn: 'code', labelColumn: 'name' }
    const model = column({ display: 'lookup', lookup })
    const states = [
      [undefined, { kind: 'lookup', text: 'S1', state: 'loading' }],
      [LOOKUP_UNCONFIGURED, { kind: 'lookup', text: 'Lookup not configured', state: 'unconfigured' }],
      [LOOKUP_FAILED, { kind: 'lookup', text: 'S1', state: 'error' }],
      [null, { kind: 'lookup', text: 'S1', state: 'missing' }],
      ['Demo Yarns', { kind: 'lookup', text: 'Demo Yarns', state: 'found' }],
    ] as const
    for (const [answer, view] of states) {
      expect(presentCell({ value: 'S1' }, model, { lookupText: () => answer })).toEqual(view)
    }
  })
})

describe('plain text', () => {
  it('speaks every cell kind as text for search and screen readers', () => {
    expect(plainText({ kind: 'empty' })).toBe(EMPTY)
    expect(plainText({ kind: 'tags', chips: [{ text: 'a', tone: 'red' }], extra: 2 })).toBe('a +2')
    expect(plainText({ kind: 'tags', chips: [{ text: 'a', tone: 'red' }], extra: 0 })).toBe('a')
    expect(plainText({ kind: 'confidence-warn', text: '1.4' })).toBe('1.4 out of range')
    expect(plainText({ kind: 'lookup', text: 'S1', state: 'missing' })).toBe('S1 not found')
    expect(plainText({ kind: 'lookup', text: 'S1', state: 'error' })).toBe("S1 couldn't load the label")
    expect(plainText({ kind: 'lookup', text: 'x', state: 'unconfigured' })).toBe('Lookup not configured')
    expect(plainText({ kind: 'lookup', text: 'Demo Yarns', state: 'found' })).toBe('Demo Yarns')
    expect(plainText({ kind: 'invalid', text: 'Missing currency code' })).toBe('Missing currency code')
    expect(plainText({ kind: 'unknown', text: 'x', display: 'pill' })).toBe('x display pill not available')
    expect(plainText({ kind: 'currency', text: 'US$1.00' })).toBe('US$1.00')
  })
})

describe('sort order', () => {
  it('compares decimal strings exactly, sorts empties last, and falls back to text order', () => {
    expect(compareValues('10.00', '9.99')).toBeGreaterThan(0)
    expect(compareValues('-0.01', '0.00')).toBeLessThan(0)
    expect(compareValues('0.10000000000000000001', '0.1')).toBeGreaterThan(0)
    expect(compareValues(null, '')).toBe(0)
    expect(compareValues(undefined, 'a')).toBe(1)
    expect(compareValues('a', null)).toBe(-1)
    expect(compareValues(2, 10)).toBeLessThan(0)
    expect(compareValues(true, false)).toBe(1)
    expect(compareValues('item 2', 'item 10')).toBeLessThan(0)
    expect(compareValues(5, 'five')).toBeLessThan(0)
  })
})
