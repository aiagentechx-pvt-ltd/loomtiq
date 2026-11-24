import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  ContractBridgeError,
  compileDataSchema,
  dataSchemaFromZod,
  decimalPattern,
  decimalString,
  moneyString,
  validateDefinition,
  validateRecord,
} from '../src/index.js'

// Inline contracts only: platform code never imports a product.
const lineSchema = z.object({
  sku: z.string().min(1),
  qty: decimalString({ scale: 3, signed: false }),
  unitPrice: moneyString({ scale: 2, currencyPointer: '/currency' }),
})

const orderSchema = z
  .object({
    number: z.string().min(1).max(40),
    currency: z.enum(['USD', 'KWD']),
    note: z.string().nullable().optional(),
    total: moneyString({ scale: 2, currency: 'USD' }),
    discountRate: decimalString({ scale: 4 }),
    lines: z.array(lineSchema).min(1),
  })
  .strict()

type Properties = Record<string, Record<string, unknown>>

describe('dataSchemaFromZod', () => {
  it('produces a draft-07 Data Schema that passes the definition check', () => {
    const result = dataSchemaFromZod(orderSchema)
    expect(result.dataSchema.$schema).toBe('http://json-schema.org/draft-07/schema#')
    expect(validateDefinition({ dataSchema: result.dataSchema, uiSchema: {} }).errors).toEqual([])
    expect(result.tier).toBe('A')
    expect(result.dataSchema.additionalProperties).toBe(false)
  })

  it('emits money and quantities in the decimal-string form with the scale', () => {
    const { dataSchema } = dataSchemaFromZod(orderSchema)
    const properties = dataSchema.properties as Properties
    expect(properties.total).toMatchObject({
      type: 'string',
      pattern: decimalPattern(2),
      'x-loomtiq': { type: 'money', scale: 2, currency: 'USD' },
    })
    expect(properties.discountRate).toMatchObject({ type: 'string', pattern: decimalPattern(4), 'x-loomtiq': { type: 'decimal', scale: 4 } })
    const items = (properties.lines as { items: { properties: Properties; additionalProperties: boolean } }).items
    expect(items.additionalProperties).toBe(false)
    expect(items.properties.unitPrice).toMatchObject({ 'x-loomtiq': { type: 'money', scale: 2, currencyPointer: '/currency' } })
    expect(items.properties.qty).toMatchObject({ pattern: decimalPattern(3, false), 'x-loomtiq': { type: 'decimal', scale: 3, signed: false } })
  })

  it('validates records the way the contract does', () => {
    const { dataSchema } = dataSchemaFromZod(orderSchema)
    const validator = compileDataSchema(dataSchema)
    const record = {
      number: 'PO-1',
      currency: 'USD',
      total: '10.50',
      discountRate: '0.0125',
      lines: [{ sku: 'A', qty: '1.5', unitPrice: '3.50' }],
    }
    expect(orderSchema.safeParse(record).success).toBe(true)
    expect(validateRecord(validator, record)).toEqual([])
    const bad = { ...record, total: '10.505', lines: [{ sku: 'A', qty: 1.5, unitPrice: '3.50' }] }
    expect(orderSchema.safeParse(bad).success).toBe(false)
    expect(validateRecord(validator, bad).map((error) => `${error.keyword}${error.pointer}`)).toEqual(['pattern/total', 'type/lines/0/qty'])
  })

  it('collapses nullable and optional fields without an anyOf', () => {
    const { dataSchema } = dataSchemaFromZod(orderSchema)
    expect((dataSchema.properties as Properties).note).toEqual({ type: ['string', 'null'] })
    expect(dataSchema.required).not.toContain('note')
  })

  it('turns a bare canonical decimal pattern into a decimal field', () => {
    const plain = z.object({ weight: z.string().regex(new RegExp(decimalPattern(3))), net: z.string().regex(new RegExp(decimalPattern(1, false))) })
    const properties = dataSchemaFromZod(plain).dataSchema.properties as Properties
    expect(properties.weight?.['x-loomtiq']).toEqual({ type: 'decimal', scale: 3 })
    expect(properties.net?.['x-loomtiq']).toEqual({ type: 'decimal', scale: 1, signed: false })
  })

  it('keeps a plain string pattern as it is', () => {
    const { dataSchema } = dataSchemaFromZod(z.object({ code: z.string().regex(/^[A-Z]{3}$/) }))
    expect((dataSchema.properties as Properties).code).toEqual({ type: 'string', pattern: '^[A-Z]{3}$' })
  })

  it('keeps a generated format pattern under the profile limit and drops one over it', () => {
    const long = new RegExp('^' + 'a'.repeat(310) + '$')
    const { dataSchema } = dataSchemaFromZod(z.object({ at: z.iso.datetime(), mail: z.email(), id: z.string().regex(long).meta({ format: 'uuid' }) }))
    const properties = dataSchema.properties as Properties
    expect(properties.at).toMatchObject({ type: 'string', format: 'date-time', pattern: expect.any(String) })
    expect(properties.mail?.format).toBe('email')
    expect(properties.id).toEqual({ type: 'string', format: 'uuid' })
  })

  it('describes the input by default and the output on request', () => {
    const withDefault = z.object({ qty: z.int().default(1), note: z.string() })
    expect(dataSchemaFromZod(withDefault).dataSchema.required).toEqual(['note'])
    expect(dataSchemaFromZod(withDefault, { io: 'output' }).dataSchema.required).toEqual(['qty', 'note'])
  })

  it('fails loudly for a contract the profile does not accept', () => {
    const union = z.object({ pick: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]) })
    expect(() => dataSchemaFromZod(union)).toThrow(ContractBridgeError)
    try {
      dataSchemaFromZod(union)
    } catch (error) {
      expect((error as ContractBridgeError).problems.map((item) => item.code)).toContain('UNSUPPORTED_KEYWORD')
    }
  })

  it('fails loudly for a contract zod cannot export', () => {
    const transformed = z.object({ n: z.string().transform((value) => value.length) })
    expect(() => dataSchemaFromZod(transformed, { io: 'output' })).toThrow(ContractBridgeError)
  })

  it('rejects a money declaration whose scale does not match the currency', () => {
    expect(() => dataSchemaFromZod(z.object({ total: moneyString({ scale: 3, currency: 'USD' }) }))).toThrow(/decimal places/)
  })

  it('builds money and decimal helpers that parse like the declared pattern', () => {
    const money = moneyString({ scale: 2 })
    expect(money.safeParse('12.34').success).toBe(true)
    expect(money.safeParse('12.345').success).toBe(false)
    expect(money.safeParse('-1').success).toBe(true)
    expect(moneyString({ scale: 2, signed: false }).safeParse('-1').success).toBe(false)
    expect(decimalString({ scale: 0 }).safeParse('1.5').success).toBe(false)
  })
})
