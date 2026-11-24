import { describe, expect, it } from 'vitest'
import { decimalPattern } from '@loomtiq/schema-core'
import { formatDateValue } from '../src/date-format.js'
import { currencyOf, decimals, formatNumber, localeOf, resolveCurrency } from '../src/format.js'
import { coerceValue } from '../src/widgets.js'
import { columnSchema, literalCell, parseTable, previewSheet, type SheetColumn } from '../src/sheet.js'

describe('formatDateValue', () => {
  it('shows an en dash for an empty or non-text value', () => {
    for (const value of [undefined, null, '', 4, {}]) expect(formatDateValue(value, 'iso')).toBe('–')
  })

  it('formats a date without a time zone shift', () => {
    expect(formatDateValue('2026-10-28', 'iso')).toBe('2026-10-28')
    expect(formatDateValue('2026-10-28', 'dmy')).toBe('28/10/2026')
    expect(formatDateValue('2026-10-28', 'medium')).toBe('28 Oct 2026')
  })

  it('formats an instant and keeps text that is not a date', () => {
    expect(formatDateValue('2026-10-28T15:00:00.000Z', 'iso')).toBe('2026-10-28T15:00:00.000Z')
    expect(formatDateValue('2026-10-28T15:00:00.000Z', 'dmy')).toMatch(/^\d{2}\/\d{2}\/2026$/)
    expect(formatDateValue('2026-10-28T15:00:00.000Z', 'medium')).toMatch(/^\d{1,2} \w{3} 2026$/)
    expect(formatDateValue('not a date', 'medium')).toBe('not a date')
  })
})

describe('format helpers', () => {
  it('counts the decimal places of a multipleOf and tolerates non-finite input', () => {
    expect(decimals(0.25)).toBe(2)
    expect(decimals(Number.NaN)).toBe(0)
    expect(decimals(0)).toBe(0)
    expect(decimals(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('defaults the locale and rejects a currency that is not a three-letter code', () => {
    expect(localeOf(undefined)).toBe('en')
    expect(localeOf('')).toBe('en')
    expect(localeOf('de')).toBe('de')
    expect(currencyOf(undefined)).toEqual({ ok: false, message: 'Missing currency code' })
    expect(currencyOf(5)).toEqual({ ok: false, message: 'Invalid currency code' })
  })
})

describe('sheet cells', () => {
  const integer = { type: 'integer' }
  const number = { type: 'number' }

  it('reads numbers, keeps non-integers text in an integer column, and treats a spaced or long number as text', () => {
    expect(literalCell('7', integer)).toBe(7)
    expect(literalCell('7.5', integer)).toBe('7.5')
    expect(literalCell('-7', number)).toBe(-7)
    expect(literalCell(' 7', number)).toBe(' 7')
    expect(literalCell('7 ', number)).toBe('7 ')
    expect(literalCell('1'.repeat(65), number)).toBe('1'.repeat(65))
    expect(literalCell('-', number)).toBe('-')
    expect(literalCell('\t-1+1', number)).toBe('\t-1+1')
    expect(literalCell('-1 \t', number)).toBe(-1)
    expect(literalCell('true', { type: 'boolean' })).toBe(true)
    expect(literalCell('false', { type: 'boolean' })).toBe(false)
    expect(literalCell('yes', { type: 'boolean' })).toBe('yes')
  })

  it('uses the schema default for an empty cell and leaves it unset otherwise', () => {
    expect(literalCell('', { type: 'string', default: 'x' })).toBe('x')
    expect(literalCell('', { type: 'string' })).toBeUndefined()
  })

  it('finds the row schema of a line field', () => {
    expect(columnSchema({ type: 'array', items: { type: 'object' } })).toEqual({ type: 'object' })
    expect(columnSchema({ type: 'array' })).toBeUndefined()
    expect(columnSchema(null)).toBeUndefined()
  })
})

describe('sheet parsing', () => {
  it('reads CRLF rows, quoted separators and doubled quotes', () => {
    expect(parseTable('a,b\r\n"x,y","he said ""hi"""\r\n', ',')).toEqual([
      ['a', 'b'],
      ['x,y', 'he said "hi"'],
    ])
    expect(parseTable('a\tb\n1\t2', '\t')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })
})

describe('sheet preview', () => {
  const columns: SheetColumn[] = [
    { name: 'sku', label: 'SKU', schema: { type: 'string' }, readOnly: false },
    { name: 'qty', label: 'Qty', schema: { type: 'string', pattern: decimalPattern(1), 'x-loomtiq': { type: 'decimal', scale: 1 }, default: '1.0' }, readOnly: false },
  ]
  const itemSchema = {
    type: 'object',
    additionalProperties: false,
    properties: { sku: { type: 'string' }, qty: columns[1]?.schema },
  }

  it('fills an omitted column from its default', async () => {
    const result = await previewSheet({ text: 'sku\nA', delimiter: '\t', columns, itemSchema, existingCount: 0 })
    expect(result.ok).toBe(true)
    expect(result.rows).toEqual([{ sku: 'A', qty: '1.0' }])
  })

  it('adds no row for a sheet that is empty or has only a header', async () => {
    const empty = await previewSheet({ text: '', delimiter: '\t', columns, itemSchema, existingCount: 0 })
    expect(empty.rows).toEqual([])
    const headerOnly = await previewSheet({ text: 'sku\tqty', delimiter: '\t', columns, itemSchema, existingCount: 0 })
    expect(headerOnly.rows).toEqual([])
  })

  it('reports a schema that cannot be compiled', async () => {
    const result = await previewSheet({
      text: 'sku\nA',
      delimiter: '\t',
      columns,
      itemSchema: { type: 'object', properties: { sku: { type: 'string', pattern: '(' } } },
      existingCount: 0,
    })
    expect(result.ok).toBe(false)
    expect(result.errors.length).toBeGreaterThan(0)
  })
})

describe('coerceValue', () => {
  const field = (patch: Record<string, unknown>) => ({ kind: 'string', widget: 'text', options: [], hasEmptyValue: false, ...patch }) as never

  it('maps empty text to the empty value or removes the key', () => {
    expect(coerceValue(field({ hasEmptyValue: true, emptyValue: 'none' }), '')).toBe('none')
    expect(coerceValue(field({}), '')).toBeUndefined()
  })

  it('keeps decimal text exactly as typed', () => {
    const decimal = field({ decimal: { kind: 'decimal', scale: 2, signed: true } })
    expect(coerceValue(decimal, '1.50')).toBe('1.50')
    expect(coerceValue(decimal, '1.239')).toBe('1.239')
    expect(coerceValue(decimal, 5)).toBe(5)
  })

  it('parses a number and keeps text that is not one so validation can reject it', () => {
    const numeric = field({ kind: 'number' })
    expect(coerceValue(numeric, '7.5')).toBe(7.5)
    expect(coerceValue(numeric, 'abc')).toBe('abc')
    expect(coerceValue(numeric, Number.NaN)).toBeUndefined()
    expect(coerceValue(numeric, Number.POSITIVE_INFINITY)).toBeUndefined()
    expect(coerceValue(numeric, 3)).toBe(3)
    const object = { not: 'a number' }
    expect(coerceValue(numeric, object)).toBe(object)
  })

  it('returns the raw value of a chosen option', () => {
    const choice = field({ options: [{ value: '1', label: 'One', raw: 1, disabled: false }] })
    expect(coerceValue(choice, '1')).toBe(1)
    expect(coerceValue(choice, '2')).toBe('2')
  })
})

describe('number format and currency pointer', () => {
  it('formats a number with and without a fixed digit count', () => {
    expect(formatNumber('en', undefined, 1234.5)).toBe('1,234.5')
    expect(formatNumber('en', 2, 1234.5)).toBe('1,234.50')
    expect(formatNumber('en', 2, 1)).toBe('1.00')
  })

  it('reads a currency from a record pointer and rejects a value that is not a code', () => {
    expect(resolveCurrency({ currencyPointer: '/code' }, { code: 'EUR' })).toEqual({ ok: true, code: 'EUR' })
    expect(resolveCurrency({ currencyPointer: '/code' }, { code: 5 })).toEqual({ ok: false, message: 'Invalid currency code' })
    expect(resolveCurrency({ currency: 'JPY' }, {})).toEqual({ ok: true, code: 'JPY' })
  })
})

describe('sheet without a header row and with a byte order mark', () => {
  const columns: SheetColumn[] = [
    { name: 'sku', label: 'SKU', schema: { type: 'string' }, readOnly: false },
    { name: 'qty', label: 'Qty', schema: { type: 'integer' }, readOnly: false },
  ]
  const itemSchema = { type: 'object', additionalProperties: false, properties: { sku: { type: 'string' }, qty: { type: 'integer' } } }

  it('maps cells to columns by position when the first row is not a header', async () => {
    const result = await previewSheet({ text: 'A\t2\nB\t3', delimiter: '\t', columns, itemSchema, existingCount: 0 })
    expect(result.ok).toBe(true)
    expect(result.rows).toEqual([
      { sku: 'A', qty: 2 },
      { sku: 'B', qty: 3 },
    ])
  })

  it('rejects a row that has more cells than there are columns', async () => {
    const result = await previewSheet({ text: 'A\t2\textra', delimiter: '\t', columns, itemSchema, existingCount: 0 })
    expect(result.ok).toBe(false)
    expect(result.rows).toEqual([])
  })

  it('ignores a byte order mark and matches a header by label', async () => {
    const result = await previewSheet({ text: '\uFEFFsku\tQty\nA\t2', delimiter: '\t', columns, itemSchema, existingCount: 0 })
    expect(result.ok).toBe(true)
    expect(result.rows).toEqual([{ sku: 'A', qty: 2 }])
  })

  it('rejects a header that lists a column twice', async () => {
    const result = await previewSheet({ text: 'sku\tsku\nA\tB', delimiter: '\t', columns, itemSchema, existingCount: 0 })
    expect(result.ok).toBe(false)
    expect(result.errors[0]?.message).toContain('listed twice')
  })

  it('stops at the row limit', async () => {
    const rows = Array.from({ length: 3 }, (_, index) => `R${index}\t${index}`).join('\n')
    const limited = await previewSheet({ text: rows, delimiter: '\t', columns, itemSchema, existingCount: 999 })
    expect(limited.ok).toBe(false)
    expect(limited.errors[0]?.message).toBe('Too many rows')
  })
})
