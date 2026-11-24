import { describe, expect, it } from 'vitest'
import {
  compileDataSchema,
  decimalPattern,
  decimalPlaces,
  decimalSpecOf,
  isDecimalGrammar,
  isDecimalText,
  SchemaCompileError,
  validateDefinition,
  validateRecord,
  validateSubmission,
} from '../src/index.js'

function moneyField(scale: number, extra: Record<string, unknown> = {}, signed = true) {
  return {
    type: 'string',
    pattern: decimalPattern(scale, signed),
    'x-loomtiq': { type: 'money', scale, ...(signed ? {} : { signed: false }), ...extra },
  }
}

function schemaOf(properties: Record<string, unknown>) {
  return { type: 'object', additionalProperties: false, properties }
}

describe('decimal patterns', () => {
  it('builds the canonical pattern for a scale', () => {
    expect(decimalPattern(2)).toBe('^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$')
    expect(decimalPattern(0)).toBe('^-?(0|[1-9][0-9]*)$')
    expect(decimalPattern(3, false)).toBe('^(0|[1-9][0-9]*)(\\.[0-9]{1,3})?$')
    expect(() => decimalPattern(-1)).toThrow(RangeError)
    expect(() => decimalPattern(1.5)).toThrow(RangeError)
    expect(() => decimalPattern(13)).toThrow(RangeError)
  })

  it('accepts only canonical decimal text at or below the scale', () => {
    for (const text of ['0', '-0', '7', '12.5', '12.50', '-0.01', '1000000.99']) expect(isDecimalText(text, 2), text).toBe(true)
    for (const text of ['1.234', '01', '1.', '.5', '1e3', '+1', '1,000.00', ' 1', '1 ', '', 'NaN', '0x10', '--1']) {
      expect(isDecimalText(text, 2), text).toBe(false)
    }
    expect(isDecimalText(1.5, 2)).toBe(false)
    expect(isDecimalText('-1', 2, false)).toBe(false)
    expect(isDecimalText('1.5', 0)).toBe(false)
    expect(isDecimalGrammar('1.23456')).toBe(true)
    expect(isDecimalGrammar('1e3')).toBe(false)
    expect(decimalPlaces('12')).toBe(0)
    expect(decimalPlaces('12.345')).toBe(3)
  })

  it('reads a decimal declaration from a schema node', () => {
    expect(decimalSpecOf(moneyField(2, { currency: 'USD' }))).toEqual({ kind: 'money', scale: 2, signed: true, currency: 'USD' })
    expect(decimalSpecOf(moneyField(2, { currencyPointer: '/currency' }, false))).toEqual({
      kind: 'money',
      scale: 2,
      signed: false,
      currencyPointer: '/currency',
    })
    expect(decimalSpecOf({ type: 'string', 'x-loomtiq': { type: 'decimal', scale: 3 } })).toEqual({ kind: 'decimal', scale: 3, signed: true })
    expect(decimalSpecOf({ type: 'string', 'x-loomtiq': { type: 'money' } })).toBeUndefined()
    expect(decimalSpecOf({ type: 'string', 'x-loomtiq': { type: 'money', scale: 99 } })).toBeUndefined()
    expect(decimalSpecOf({ type: 'string' })).toBeUndefined()
    expect(decimalSpecOf(null)).toBeUndefined()
  })
})

describe('decimal declarations in the definition check', () => {
  const codes = (properties: Record<string, unknown>) =>
    validateDefinition({ dataSchema: schemaOf(properties), uiSchema: {} }).errors.map((error) => `${error.code}${error.pointer}`)

  it('accepts a money string, a nullable decimal, and a three-decimal currency', () => {
    expect(
      codes({
        price: moneyField(2, { currency: 'USD' }),
        qty: { type: ['string', 'null'], pattern: decimalPattern(3), 'x-loomtiq': { type: 'decimal', scale: 3 } },
        dinar: moneyField(3, { currency: 'KWD' }),
        yen: moneyField(0, { currency: 'JPY' }),
      }),
    ).toEqual([])
  })

  it('rejects money declared as a number', () => {
    expect(codes({ price: { type: 'number', multipleOf: 0.01, 'x-loomtiq': { type: 'money', scale: 2 } } })).toEqual([
      'DECIMAL_TYPE/price',
      'DECIMAL_PATTERN/price',
      'DECIMAL_BOUNDS/price',
    ])
    expect(codes({ qty: { type: 'integer', 'x-loomtiq': { type: 'decimal', scale: 0 } } })).toContain('DECIMAL_TYPE/qty')
  })

  it('rejects a pattern that is not the canonical one for the scale', () => {
    expect(codes({ price: { ...moneyField(2), pattern: '^[0-9.]+$' } })).toEqual(['DECIMAL_PATTERN/price'])
    expect(codes({ price: { ...moneyField(2), pattern: decimalPattern(3) } })).toEqual(['DECIMAL_PATTERN/price'])
    const { pattern: _pattern, ...unpatterned } = moneyField(2)
    expect(codes({ price: unpatterned })).toEqual(['DECIMAL_PATTERN/price'])
  })

  it('rejects keywords that do nothing on a string', () => {
    for (const keyword of ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf']) {
      expect(codes({ price: { ...moneyField(2), [keyword]: 1 } }), keyword).toEqual(['DECIMAL_BOUNDS/price'])
    }
  })

  it('checks the scale and the currency table', () => {
    expect(codes({ price: { type: 'string', 'x-loomtiq': { type: 'money' } } })).toEqual(['DECIMAL_SCALE/price'])
    expect(codes({ price: { type: 'string', 'x-loomtiq': { type: 'decimal', scale: 13 } } })).toContain('DECIMAL_SCALE/price')
    expect(codes({ price: moneyField(3, { currency: 'USD' }) })).toEqual(['DECIMAL_SCALE/price'])
    expect(codes({ price: moneyField(2, { currency: 'JPY' }) })).toEqual(['DECIMAL_SCALE/price'])
    expect(codes({ price: moneyField(2, { currency: 'ZZZ' }) })).toEqual(['UNKNOWN_CURRENCY/price'])
    expect(codes({ rate: { type: 'string', pattern: decimalPattern(4), 'x-loomtiq': { type: 'decimal', scale: 4, currency: 'USD' } } })).toEqual([])
  })

  it('offers the money widget and the currency display only on decimal fields', () => {
    const price = moneyField(2, { currency: 'USD' })
    const dataSchema = schemaOf({ price, count: { type: 'number' } })
    const ui = (field: string, value: Record<string, unknown>) => ({ [field]: { 'ui:loomtiq': value } })
    const report = (uiSchema: Record<string, unknown>) =>
      validateDefinition({ dataSchema, uiSchema }).errors.map((error) => `${error.code}${error.pointer}`)
    expect(report(ui('price', { widget: 'money', display: 'currency' }))).toEqual([])
    expect(report(ui('count', { widget: 'money' }))).toEqual(['INCOMPATIBLE_WIDGET/count'])
    expect(report(ui('count', { display: 'currency' }))).toEqual(['INCOMPATIBLE_DISPLAY/count'])
  })
})

describe('decimal values at validation time', () => {
  const dataSchema = schemaOf({
    amount: moneyField(2, { currency: 'USD' }),
    dinar: moneyField(3, { currency: 'KWD' }),
    qty: { type: 'string', pattern: decimalPattern(3, false), 'x-loomtiq': { type: 'decimal', scale: 3, signed: false } },
  })

  it('accepts exact decimal strings', () => {
    const validator = compileDataSchema(dataSchema)
    expect(validateRecord(validator, { amount: '0.30', dinar: '1.239', qty: '2.5' })).toEqual([])
    expect(validateRecord(validator, { amount: '-12.5' })).toEqual([])
  })

  it('rejects more decimal places than the scale and names the scale', () => {
    const validator = compileDataSchema(dataSchema)
    const errors = validateRecord(validator, { amount: '1.239', dinar: '1.2395', qty: '1.0001' })
    expect(errors.map((error) => `${error.keyword}${error.pointer}`)).toEqual(['pattern/amount', 'pattern/dinar', 'pattern/qty'])
    expect(errors[0]?.message).toBe('Enter a number with at most 2 decimal places, without grouping or an exponent')
    expect(errors[2]?.message).toBe('Enter a number with at most 3 decimal places and no minus sign, without grouping or an exponent')
  })

  it('rejects grouping, exponents, padding and a negative where none is allowed', () => {
    const validator = compileDataSchema(dataSchema)
    for (const text of ['1,000.00', '1e2', '007.50', '+5', ' 5', '5.']) {
      expect(validateRecord(validator, { amount: text }).map((error) => error.keyword), text).toEqual(['pattern'])
    }
    expect(validateRecord(validator, { qty: '-1' }).map((error) => error.keyword)).toEqual(['pattern'])
  })

  it('rejects a JSON number where a decimal string is required, on the server and in either engine', async () => {
    for (const engine of ['ajv', 'interpreter'] as const) {
      const validator = compileDataSchema(dataSchema, { engine })
      const errors = validateRecord(validator, { amount: 12.5 })
      expect(errors.map((error) => `${error.keyword}${error.pointer}`), engine).toEqual(['type/amount'])
      expect(errors[0]?.message).toBe('Must be a decimal string, not a number')
      expect(validateRecord(validator, { amount: '0.30', qty: '1.5' }), engine).toEqual([])
      expect(validateRecord(validator, { qty: '1.0001' }).map((error) => error.keyword), engine).toEqual(['pattern'])
    }
    const submitted = await validateSubmission({ dataSchema, uiSchema: {}, record: { amount: 12.5 } })
    expect(submitted.map((error) => `${error.keyword}${error.pointer}`)).toEqual(['type/amount'])
  })

  it('keeps 0.1 and 0.2 exact because the stored values are strings', () => {
    const validator = compileDataSchema(dataSchema)
    expect(validateRecord(validator, { amount: '0.1' })).toEqual([])
    expect(validateRecord(validator, { amount: '0.2' })).toEqual([])
    expect(0.1 + 0.2).not.toBe(0.3)
  })

  it('refuses to compile a schema that declares money as a number', () => {
    const wrong = schemaOf({ amount: { type: 'number', 'x-loomtiq': { type: 'money', scale: 2 } } })
    expect(() => compileDataSchema(wrong)).toThrow(SchemaCompileError)
    expect(() => compileDataSchema(wrong, { engine: 'interpreter' })).toThrow(/decimal string/)
  })
})
