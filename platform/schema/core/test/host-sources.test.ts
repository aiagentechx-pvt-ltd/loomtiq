import { describe, expect, it } from 'vitest'
import { supplierSource } from './support/memory-source.js'

describe('in-memory data source', () => {
  it('searches an in-memory table without returning every row for an empty query', async () => {
    const source = supplierSource()
    expect((await source.search('', [], { limit: 10 })).rows).toEqual([])
    const page = await source.search('nor', [], { limit: 10 })
    expect(page.rows.map((row) => row.key)).toEqual(['NWG-001'])
    expect(page.rows[0]?.values.name).toBe('Northwind Glass')
    const filtered = await source.search('a', [{ column: 'country', op: 'eq', value: 'PE' }], { limit: 50 })
    expect(filtered.rows.map((row) => row.key)).toEqual(['IN-9'])
  })
})
