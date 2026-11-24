// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decimalPattern } from '@loomtiq/schema-core'
import { SchemaForm, browserErrors, previewSheet, type SheetColumn } from '../src/index.js'
import { extremeOf, formatDecimalText, formatMoneyText, multiplyExact, operandOf, padToScale, sumExact } from '../src/decimal.js'
import { literalCell } from '../src/sheet.js'
import { clearFormModelCache } from '../src/model.js'

afterEach(() => {
  cleanup()
  clearFormModelCache()
})

function money(scale: number, extra: Record<string, unknown> = {}, title = 'Amount') {
  return {
    type: 'string',
    title,
    pattern: decimalPattern(scale),
    'x-loomtiq': { type: 'money', scale, ...extra },
  }
}

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    usd: money(2, { currency: 'USD' }, 'US amount'),
    dinar: money(3, { currency: 'KWD' }, 'Dinar amount'),
  },
}

describe('typing a decimal amount', () => {
  it('keeps what was typed as a string and never rounds or reformats it', async () => {
    const onSubmit = vi.fn()
    render(<SchemaForm dataSchema={dataSchema} uiSchema={{}} mode="submit" value={{}} onSubmit={onSubmit} />)
    const usd = screen.getByLabelText('US amount')
    fireEvent.change(usd, { target: { value: '0.1' } })
    fireEvent.blur(usd)
    expect(usd).toHaveValue('0.1')
    fireEvent.change(usd, { target: { value: '0.10' } })
    fireEvent.blur(usd)
    expect(usd).toHaveValue('0.10')
    fireEvent.change(screen.getByLabelText('Dinar amount'), { target: { value: '1.239' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ usd: '0.10', dinar: '1.239' })
  })

  it('rejects a value with more places than the scale and does not round it', async () => {
    const onSubmit = vi.fn()
    render(<SchemaForm dataSchema={dataSchema} uiSchema={{}} mode="submit" value={{}} onSubmit={onSubmit} />)
    const usd = screen.getByLabelText('US amount')
    fireEvent.change(usd, { target: { value: '1.239' } })
    fireEvent.blur(usd)
    expect(usd).toHaveValue('1.239')
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findAllByText('Enter a number with at most 2 decimal places, without grouping or an exponent')).not.toHaveLength(0)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(usd).toHaveValue('1.239')
  })

  it('accepts a three-decimal currency and rejects a fourth place', async () => {
    const accepted = await browserErrors({ dataSchema, uiSchema: {}, mode: 'submit', record: { dinar: '12.345' } })
    expect(accepted).toEqual([])
    const rejected = await browserErrors({ dataSchema, uiSchema: {}, mode: 'submit', record: { dinar: '12.3456' } })
    expect(rejected.map((error) => `${error.keyword}${error.pointer}`)).toEqual(['pattern/dinar'])
  })

  it('rejects a JSON number where a decimal string is required', async () => {
    const errors = await browserErrors({ dataSchema, uiSchema: {}, mode: 'submit', record: { usd: 12.5 } })
    expect(errors.map((error) => `${error.keyword}${error.pointer}`)).toEqual(['type/usd'])
    expect(errors[0]?.message).toBe('Must be a decimal string, not a number')
  })

  it('shows a stored JSON number as an error and keeps its text', () => {
    render(<SchemaForm dataSchema={dataSchema} uiSchema={{}} mode="submit" value={{ usd: 12.5 }} />)
    expect(screen.getByLabelText('US amount')).toHaveValue('12.5')
  })
})

const lineSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          qty: { type: 'string', title: 'Qty', pattern: decimalPattern(1), 'x-loomtiq': { type: 'decimal', scale: 1 } },
          price: money(2, { currency: 'USD' }, 'Price'),
        },
      },
    },
  },
}
const lineUi = {
  lines: {
    'ui:loomtiq': {
      grid: {
        columns: [{ field: 'qty' }, { field: 'price' }],
        computed: [{ id: 'line', label: 'Line', op: 'multiply', of: ['qty', 'price'] }],
        totals: [
          { column: 'qty', op: 'sum', label: 'Qty sum' },
          { column: 'line', op: 'sum', label: 'Line sum' },
        ],
      },
    },
  },
}

describe('decimal line items', () => {
  it('adds 0.1 and 0.2 exactly in a total', () => {
    render(
      <SchemaForm
        dataSchema={lineSchema}
        uiSchema={lineUi}
        mode="submit"
        value={{
          lines: [
            { qty: '0.1', price: '1.00' },
            { qty: '0.2', price: '1.00' },
          ],
        }}
      />,
    )
    expect(screen.getByText(/Qty sum:/).textContent).toContain('0.3')
    expect(screen.getByText(/Qty sum:/).textContent).not.toContain('0.30000000000000004')
    expect(screen.getByText(/Line sum:/).textContent).toContain('0.30')
  })

  it('multiplies and rounds half up once, at the computed scale', () => {
    render(<SchemaForm dataSchema={lineSchema} uiSchema={lineUi} mode="submit" value={{ lines: [{ qty: '1.5', price: '0.05' }] }} />)
    expect(screen.getAllByText('0.08').length).toBeGreaterThan(0)
  })

  it('edits a line value as text and submits the string', async () => {
    const onSubmit = vi.fn()
    render(<SchemaForm dataSchema={lineSchema} uiSchema={lineUi} mode="submit" value={{ lines: [{ qty: '1.0', price: '2.00' }] }} onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '3.10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ lines: [{ qty: '1.0', price: '3.10' }] })
  })
})

const columns: SheetColumn[] = [
  { name: 'qty', label: 'Qty', schema: lineSchema.properties.lines.items.properties.qty, readOnly: false },
  { name: 'price', label: 'Price', schema: lineSchema.properties.lines.items.properties.price, readOnly: false },
]

async function paste(text: string, delimiter: '\t' | ',' = '\t') {
  return previewSheet({ text, delimiter, columns, itemSchema: lineSchema.properties.lines.items, existingCount: 0 })
}

describe('pasting and importing decimals', () => {
  it('keeps pasted decimals as text, including a leading minus', async () => {
    const result = await paste('qty\tprice\n0.1\t-12.50\n0.2\t0.30')
    expect(result.ok).toBe(true)
    expect(result.rows).toEqual([
      { qty: '0.1', price: '-12.50' },
      { qty: '0.2', price: '0.30' },
    ])
  })

  it('rejects a value with more places than the scale instead of rounding it', async () => {
    const result = await paste('qty\tprice\n0.1\t1.239')
    expect(result.ok).toBe(false)
    expect(result.rows).toEqual([])
    expect(result.errors[0]).toMatchObject({ row: 1, field: 'price', keyword: 'pattern', value: '1.239' })
  })

  it('rejects an exponent, grouping, a formula, and a CSV amount that is not canonical', async () => {
    for (const text of ['1e2', '1,234.50', '-1+1', '=1+1', '007.00', '+5']) {
      const result = await paste(`qty,price\n1.0,${JSON.stringify(text)}`, ',')
      expect(result.ok, text).toBe(false)
      expect(result.errors.some((error) => error.field === 'price' && error.value === text), text).toBe(true)
    }
  })

  it('leaves a decimal cell as text and a plain number as a number', () => {
    expect(literalCell('12.50', columns[1]!.schema)).toBe('12.50')
    expect(literalCell('-0.1', columns[1]!.schema)).toBe('-0.1')
    expect(literalCell('5', { type: 'integer' })).toBe(5)
  })
})

describe('exact arithmetic helpers', () => {
  it('reads decimal strings and whole numbers, and nothing else', () => {
    expect(operandOf('1.5')).toBe('1.5')
    expect(operandOf(4)).toBe('4')
    expect(operandOf(1.5)).toBeUndefined()
    expect(operandOf('1e3')).toBeUndefined()
    expect(operandOf('x')).toBeUndefined()
    expect(operandOf(null)).toBeUndefined()
  })

  it('multiplies, sums, and compares without a float step', () => {
    expect(multiplyExact(['1.5', '1.25'], undefined)).toBe('1.875')
    expect(multiplyExact(['1.5', '1.25'], 2)).toBe('1.88')
    expect(multiplyExact(['0.1', '3'], 1)).toBe('0.3')
    expect(sumExact(['0.1', '0.2'])).toBe('0.3')
    expect(sumExact([])).toBe('0')
    expect(extremeOf(['9.50', '10.25', '-1'], 'max')).toBe('10.25')
    expect(extremeOf(['9.50', '10.25', '-1'], 'min')).toBe('-1')
    expect(extremeOf([], 'min')).toBe('0')
    expect(padToScale('1.5', 2)).toBe('1.50')
    expect(padToScale('1.234', 2)).toBe('1.234')
    expect(padToScale('1.5', undefined)).toBe('1.5')
  })

  it('formats money and decimals through the money package', () => {
    expect(formatMoneyText('en', 'USD', '1234.5', 2)).toBe('$1,234.50')
    expect(formatMoneyText('en', 'KWD', '1.239', 3)).toContain('1.239')
    expect(formatMoneyText('en', 'USD', '0.0125', 4)).toBe('USD 0.0125')
    expect(() => formatMoneyText('en', 'ZZZ', '1.00', 2)).toThrow()
    expect(formatDecimalText('en', '1234.5', 2)).toBe('1,234.50')
    expect(formatDecimalText('de', '1234.567', 2)).toBe('1.234,567')
  })
})
