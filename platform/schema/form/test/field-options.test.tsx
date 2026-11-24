// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { uiLoomtiqFieldSchema } from '@loomtiq/schema-core'
import { afterEach, describe, expect, it } from 'vitest'
import { SchemaForm } from '../src/index.js'
import { formatMoney } from '@loomtiq/money'
import { decimalPattern } from '@loomtiq/schema-core'
import { formatNumber } from '../src/format.js'
import { clearFormModelCache } from '../src/model.js'

afterEach(() => {
  cleanup()
  clearFormModelCache()
})

describe('ui:loomtiq field decimals, currency, and tag fallback', () => {
  it('accepts decimals and currency, and the read-only value uses both', () => {
    expect(uiLoomtiqFieldSchema.safeParse({ display: 'currency', currency: 'EUR', decimals: 3 }).success).toBe(true)
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: {
            amount: {
              type: 'string',
              title: 'Amount',
              readOnly: true,
              default: '12.50',
              pattern: decimalPattern(2),
              'x-loomtiq': { type: 'money', currency: 'EUR', scale: 2 },
            },
          },
        }}
        uiSchema={{ amount: { 'ui:loomtiq': { display: 'currency', currency: 'EUR' } } }}
        mode="submit"
        value={{ amount: '12.50' }}
      />,
    )
    expect(screen.getByText(formatMoney({ amount: '12.50', currency: 'EUR' }, 'en'))).toBeTruthy()
  })

  it('uses decimals on a number display', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: { qty: { type: 'number', title: 'Qty', readOnly: true, default: 1.5 } },
        }}
        uiSchema={{ qty: { 'ui:loomtiq': { display: 'number', decimals: 3 } } }}
        mode="submit"
        value={{ qty: 1.5 }}
      />,
    )
    expect(screen.getByText(formatNumber('en', 3, 1.5))).toBeTruthy()
  })

  it('rejects a lowercase currency and a fractional decimal count', () => {
    const currency = uiLoomtiqFieldSchema.safeParse({ display: 'currency', currency: 'usd' })
    const places = uiLoomtiqFieldSchema.safeParse({ decimals: 1.5 })
    const negative = uiLoomtiqFieldSchema.safeParse({ decimals: -1 })
    expect(currency.success).toBe(false)
    expect(places.success).toBe(false)
    expect(negative.success).toBe(false)
    if (currency.success) throw new Error('lowercase currency was accepted')
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { amount: { type: 'number', title: 'Amount' } } }}
        uiSchema={{ amount: { 'ui:loomtiq': { display: 'currency', currency: 'usd', decimals: 1.5 } } }}
        value={{ amount: 12.5 }}
      />,
    )
    expect(screen.getByText(currency.error.issues[0]?.message ?? '')).toBeTruthy()
    expect(screen.queryByText(formatMoney({ amount: '12.50', currency: 'USD' }, 'en'))).toBeNull()
  })

  it('renders an omitted tagFallback as neutral', () => {
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: { state: { type: 'string', title: 'State', readOnly: true, default: 'open' } },
        }}
        uiSchema={{ state: { 'ui:loomtiq': { display: 'tag' } } }}
        mode="submit"
        value={{ state: 'open' }}
      />,
    )
    expect(screen.getByText('open').className).toContain('lmtq-form-tone-neutral')
  })
})
