import { describe, expect, it } from 'vitest'
import {
  checkEdits,
  gridLayoutSchema,
  uiLoomtiqRootSchema,
  validateLookups,
  xLoomtiqSchema,
} from '../src/index.js'

describe('zod schemas, edits, and lookups', () => {
  it('rejects unknown keys and accepts the review-queue grid', () => {
    expect(xLoomtiqSchema.safeParse({ type: 'money', extra: true }).success).toBe(false)
    expect(uiLoomtiqRootSchema.safeParse({ version: 1, steps: true, purpose: 'submit' }).success).toBe(true)
    const layout = {
      schemaVersion: 1,
      kind: 'grid',
      id: 'review-queue',
      rowKey: '/id',
      columns: [
        { id: 'c_sel', pointer: '$select' },
        { id: 'c_po', pointer: '/poNumber', label: 'PO', width: 110, pin: 'left', sortable: true },
        {
          id: 'c_sup',
          pointer: '/supplier',
          label: 'Supplier',
          width: 170,
          display: 'tag',
          tagRules: [{ match: 'Northwind Glass', tone: 'indigo' }],
          tagFallback: 'neutral',
          sortable: true,
          filterable: true,
        },
        { id: 'c_tot', pointer: '/total', label: 'Total', display: 'currency', currency: 'USD', width: 120, align: 'end' },
        { id: 'c_date', pointer: '/orderDate', label: 'Ordered', display: 'date', dateStyle: 'medium' },
        {
          id: 'c_conf',
          pointer: '/extractConfidence',
          label: 'Confidence',
          display: 'confidence',
          thresholds: { low: 0.7, mid: 0.85 },
        },
        { id: 'c_lines', pointer: '/lines', label: 'Lines', display: 'count', width: 80 },
        { id: 'c_stat', pointer: '$status', label: 'Status', display: 'badge' },
        { id: 'c_age', pointer: '$age', label: 'Age', sortable: true, hidden: false },
      ],
      defaultSort: [{ pointer: '$age', dir: 'desc' }],
      pageSize: 50,
      card: { title: 'c_sup', subtitle: 'c_po', fields: ['c_tot', 'c_conf', 'c_stat', 'c_age'] },
    }
    expect(gridLayoutSchema.safeParse(layout).success).toBe(true)
  })

  it('rejects fixed-row count changes and keeps an unchanged unplaced value', () => {
    const dataSchema = {
      type: 'object',
      properties: {
        rows: { type: 'array', items: { type: 'object', properties: { n: { type: 'number' } } }, 'x-loomtiq': { fixedRows: true } },
        secret: { type: 'string' },
      },
    }
    const uiSchema = {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/rows'] }] },
    }
    const before = { rows: [{ n: 1 }], secret: 'keep' }
    expect(checkEdits({ dataSchema, uiSchema, before, after: { rows: [{ n: 1 }, { n: 2 }], secret: 'keep' } }).map((e) => e.pointer)).toContain('/rows')
    expect(checkEdits({ dataSchema, uiSchema, before, after: before })).toEqual([])
    expect(checkEdits({ dataSchema, uiSchema, before, after: { rows: [{ n: 1 }], secret: 'changed' } }).map((e) => e.keyword)).toContain('notEditable')
  })

  it('reports lookup, lookupFilter, and lookupAccess', async () => {
    const dataSchema = {
      type: 'object',
      properties: {
        country: { type: 'string' },
        supplier: {
          type: 'string',
          'x-loomtiq': { lookup: { source: 'dataset:s', valueColumn: 'code', filter: { column: 'country', fromPointer: '/country' } } },
        },
        note: { type: 'string', 'x-loomtiq': { lookup: { source: 'dataset:s', valueColumn: 'code', allowFreeText: true } } },
        other: { type: 'string', 'x-loomtiq': { lookup: { source: 'dataset:secret', valueColumn: 'code' } } },
      },
    }
    const denied = await validateLookups({
      dataSchema,
      record: { country: 'IN', supplier: 'S-1', note: 'free', other: 'nope' },
      resolver: {
        existing: async (source) => (source === 'dataset:secret' ? { found: new Set(), denied: true } : { found: new Set(['S-1']) }),
      },
    })
    expect(denied.map((error) => error.keyword)).toContain('lookupAccess')
    expect(denied.map((error) => error.keyword)).not.toContain('lookup')

    const missing = await validateLookups({
      dataSchema,
      record: { country: 'IN', supplier: 'missing', note: 'free' },
      resolver: { existing: async () => ({ found: new Set<string>() }) },
    })
    expect(missing).toEqual([expect.objectContaining({ pointer: '/supplier', keyword: 'lookupFilter' })])

    const emptyFilter = await validateLookups({
      dataSchema,
      record: { supplier: 'S-1' },
      resolver: { existing: async () => ({ found: new Set(['S-1']) }) },
    })
    expect(emptyFilter).toEqual([expect.objectContaining({ pointer: '/supplier', keyword: 'lookupFilter' })])
  })
})
