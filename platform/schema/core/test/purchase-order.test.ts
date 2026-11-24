import { describe, expect, it } from 'vitest'
import { checkEdits, compileDataSchema, validateDefinition, validateRecord } from '../src/index.js'
import { purchaseOrder } from './fixture.js'

const expectedErrors = [
  {
    pointer: '/deliveryAddress',
    keyword: 'required',
    message: 'Required',
    params: { missingProperty: 'deliveryAddress' },
  },
  {
    pointer: '/supplier',
    keyword: 'minLength',
    message: 'Supplier is required',
    params: { limit: 1 },
  },
  {
    pointer: '/lines/1/discount',
    keyword: 'additionalProperties',
    message: 'Not an allowed field',
    params: { additionalProperty: 'discount' },
  },
  {
    pointer: '/lines/1/qty',
    keyword: 'minimum',
    message: 'Quantity must be at least 1',
    params: { comparison: '>=', limit: 1 },
  },
]

describe('purchase order', () => {
  it('accepts the purchase-order pair with no errors or warnings', () => {
    const po = purchaseOrder()
    const result = validateDefinition({ dataSchema: po.dataSchema, uiSchema: po.uiSchema })
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.tier).toBe('A')
  })

  it('reproduces the expected error list exactly', () => {
    const po = purchaseOrder()
    const stored = {
      poNumber: 'PO-10482',
      supplier: 'Northwind',
      status: 'open',
      orderDate: '2026-10-27',
      currency: 'USD',
      extractConfidence: 0.82,
      deliveryMethod: 'pickup',
      deliveryAddress: '1 Old Wharf',
      lines: [{ sku: 'GL-100', qty: 1, unitPrice: '10.00' }],
      total: '10.00',
    }
    expect(stored).not.toEqual(po.submit)
    expect(checkEdits({ dataSchema: po.dataSchema, uiSchema: po.uiSchema, before: stored, after: po.submit })).toEqual([])
    const errors = validateRecord(compileDataSchema(po.dataSchema), po.submit)
    expect(errors).toEqual(expectedErrors)
  })

  it('accepts a complete purchase order', () => {
    const po = purchaseOrder()
    const validator = compileDataSchema(po.dataSchema)
    const record = {
      poNumber: 'PO-10482',
      supplier: 'Northwind',
      status: 'open',
      orderDate: '2026-10-28',
      currency: 'USD',
      extractConfidence: 0.82,
      deliveryMethod: 'courier',
      deliveryAddress: '12 Dock Street',
      lines: [{ sku: 'GL-220', qty: 4, unitPrice: '112.50' }],
      total: '450.00',
    }
    expect(validateRecord(validator, record)).toEqual([])
  })

  it('stops at a read-only change before schema validation would matter', () => {
    const po = purchaseOrder()
    const before = {
      ...(po.submit as Record<string, unknown>),
      supplier: 'Northwind',
      deliveryAddress: '12 Dock Street',
      lines: [
        { sku: 'GL-220', qty: 4, unitPrice: '112.50' },
        { sku: 'GL-221', qty: 1, unitPrice: '19.99' },
      ],
    }
    const after = { ...before, status: 'matched' }
    expect(
      checkEdits({ dataSchema: po.dataSchema, uiSchema: po.uiSchema, before, after }),
    ).toEqual([
      {
        pointer: '/status',
        keyword: 'readOnly',
        message: "This field can't be changed",
        params: {},
      },
    ])
  })
})
