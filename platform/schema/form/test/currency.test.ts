import { decimals, resolveCurrency } from '../src/format.js'
import { scalarText } from '../src/plain.js'
import { blockingUnsafe } from '../src/unsafe.js'
import { describe, expect, it } from 'vitest'

describe('currency and decimals', () => {
  it('reads a fixed currency and a pointer', () => {
    expect(resolveCurrency({ currency: 'USD' }, {})).toEqual({ ok: true, code: 'USD' })
    expect(resolveCurrency({ currencyPointer: '/currency' }, { currency: 'EUR' })).toEqual({ ok: true, code: 'EUR' })
    expect(resolveCurrency({ currencyPointer: '/missing' }, {})).toEqual({ ok: false, message: 'Missing currency code' })
    expect(resolveCurrency({ currency: 'usd' }, {}).ok).toBe(false)
  })

  it('counts digits after the decimal point, including exponent form', () => {
    expect(decimals(1)).toBe(0)
    expect(decimals(0.01)).toBe(2)
    expect(decimals(0.001)).toBe(3)
    expect(decimals(1e-7)).toBe(7)
    expect(decimals(5e-10)).toBe(10)
    expect(decimals(2.5e-7)).toBe(8)
  })

  it('prints scalars without throwing on objects', () => {
    const bag = Object.create(null) as Record<string, unknown>
    bag.city = 'Dock'
    expect(scalarText(bag)).toBe('{"city":"Dock"}')
    expect(scalarText('a')).toBe('a')
    expect(scalarText(Number.NaN)).toBe('NaN')
    expect(scalarText(Number.POSITIVE_INFINITY)).toBe('Infinity')
    expect(scalarText(null)).toBe('')
    expect(scalarText(undefined)).toBe('')
    expect(scalarText(true)).toBe('true')
    expect(scalarText(Symbol('s'))).toBe('')
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(scalarText(cycle)).toBe('')
  })

  it('reports each unsafe key once across sources', () => {
    const row = Object.create(null) as Record<string, unknown>
    Object.defineProperty(row, '__proto__', { value: 1, enumerable: true })
    const errors = blockingUnsafe([undefined, row, row])
    expect(errors).toEqual([
      { pointer: '/__proto__', keyword: 'unsafeKey', message: 'This field name is not allowed', params: { key: '__proto__' } },
    ])
    const both = Object.create(null) as Record<string, unknown>
    Object.defineProperty(both, '__proto__', { value: 1, enumerable: true })
    Object.defineProperty(both, 'constructor', { value: 2, enumerable: true })
    expect(blockingUnsafe([both]).map((error) => error.params.key).sort()).toEqual(['__proto__', 'constructor'])
  })
})
