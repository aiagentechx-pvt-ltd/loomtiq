import { describe, expect, it } from 'vitest'
import { changedPointers, duplicateLineKeys, lineCellErrors, lineRowKey, lineSlot } from '../src/line-commit.js'

describe('line commit helpers', () => {
  it('reads a string or finite number key and ignores an empty or non-scalar key', () => {
    expect(lineRowKey({ id: 'a' }, '/id')).toBe('a')
    expect(lineRowKey({ id: 7 }, '/id')).toBe('7')
    expect(lineRowKey({ id: '' }, '/id')).toBeNull()
    expect(lineRowKey({ id: Number.NaN }, '/id')).toBeNull()
    expect(lineRowKey({ id: { n: 1 } }, '/id')).toBeNull()
    expect(lineRowKey({}, '/id')).toBeNull()
    expect(duplicateLineKeys([{ id: 'a' }, { id: '' }, { id: 'a' }, { id: 3 }], '/id')).toEqual(new Set(['a']))
    expect(lineSlot([{ id: 'b' }, { id: 'a' }], '/id', 'a')).toBe(1)
    expect(lineSlot([{ id: 'b' }], '/id', 'a')).toBe(-1)
  })

  it('lists changed field pointers and keeps absolute cell errors on their row', () => {
    expect(changedPointers({ sku: 'A', qty: 1 }, { qty: 2, note: 'n' })).toEqual(['/note', '/qty', '/sku'])
    expect(changedPointers('nope', null)).toEqual([])
    const errors = [
      { pointer: '/lines/1/batch_no', keyword: 'conflict', message: 'Taken', params: {} },
      { pointer: '/batch_no', keyword: 'conflict', message: 'Relative', params: {} },
      { pointer: 'batch_no', keyword: 'conflict', message: 'Bare', params: {} },
    ]
    expect(lineCellErrors(errors, '/lines', 1).map((error) => error.pointer)).toEqual([
      '/lines/1/batch_no',
      '/lines/1/batch_no',
      'batch_no',
    ])
  })
})