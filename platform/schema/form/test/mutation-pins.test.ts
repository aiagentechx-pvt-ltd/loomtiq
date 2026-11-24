import { describe, expect, it } from 'vitest'
import { LIMITS } from '@loomtiq/schema-core'
import { gateRecord, limitError, measureRecord } from '../src/assess.js'
import { isRecord, isUnsafeKey, jsonType, plainCopy, readOwn, toFormValue } from '../src/plain.js'
import { unsafeErrors } from '../src/unsafe.js'
import { concretePointer, controlToken, deletePath, isVisible, matchesAtom, readPath, writePath } from '../src/values.js'

function nest(depth: number): unknown {
  let value: unknown = 'leaf'
  for (let level = 0; level < depth; level += 1) value = { child: value }
  return value
}

describe('mutation pins: plain copies and the size gate', () => {
  it('copies own data, keeps unsafe keys, and stops at the depth boundary', () => {
    expect(isRecord(null)).toBe(false)
    expect(isRecord([])).toBe(false)
    expect(isRecord(new Date())).toBe(false)
    expect(isRecord({})).toBe(true)
    expect(isRecord(Object.create(null))).toBe(true)
    expect(isRecord(Object.create(Object.create(null)))).toBe(false)
    const getter = {}
    Object.defineProperty(getter, 'hidden', { enumerable: true, get() { return 1 } })
    expect(readOwn(getter, 'hidden')).toBeUndefined()
    expect(readOwn(getter, 'missing')).toBeUndefined()
    expect(jsonType({ type: 'string' })).toBe('string')
    expect(jsonType({ type: ['null', 'string'] })).toBe('string')
    expect(jsonType({ type: ['null'] })).toBeUndefined()
    expect(jsonType({ type: [1, 'integer'] })).toBe('integer')
    expect(jsonType({ properties: { a: {} } })).toBe('object')
    expect(jsonType({ title: 'x' })).toBeUndefined()
    expect(plainCopy(nest(32))).toBeTruthy()
    expect(() => plainCopy(nest(33))).toThrow('Record is nested too deeply')
    let rows: unknown = 'leaf'
    for (let level = 0; level < 33; level += 1) rows = [rows]
    expect(() => plainCopy(rows)).toThrow('Record is nested too deeply')
    const source = Object.create(null) as Record<string, unknown>
    Object.defineProperty(source, '__proto__', { value: { z: 1 }, enumerable: true, writable: true, configurable: true })
    source.rows = [1, { a: 2 }]
    source.child = { a: 1 }
    const copied = plainCopy(source) as Record<string, unknown>
    expect(Object.getPrototypeOf(copied)).toBeNull()
    expect(Object.getOwnPropertyDescriptor(copied, '__proto__')).toMatchObject({ enumerable: true, writable: true, configurable: true, value: { z: 1 } })
    const revived = toFormValue(source) as Record<string, unknown>
    expect(Object.getPrototypeOf(revived)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(revived, '__proto__')).toMatchObject({ enumerable: true, writable: true, configurable: true })
    expect(Object.getPrototypeOf(revived.child)).toBe(Object.prototype)
    expect(Object.getPrototypeOf((revived.rows as object[])[1])).toBeNull()
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined()
    expect(isUnsafeKey('__proto__')).toBe(true)
    expect(isUnsafeKey('title')).toBe(false)
    expect(toFormValue([1, 'a'])).toEqual([1, 'a'])
    expect(toFormValue('text')).toBe('text')
  })

  it('measures size before the walk and names the limit', () => {
    expect(limitError('Record is too large')).toEqual({ pointer: '', keyword: 'limit', message: 'Record is too large', params: {} })
    expect('limit' in limitError('Record is too large').params).toBe(false)
    expect(limitError('Record is too large', 4)).toEqual({ pointer: '', keyword: 'limit', message: 'Record is too large', params: { limit: 4 } })
    expect(measureRecord(() => 1)).toEqual({ ok: false, error: limitError('Record is not serialisable JSON') })
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(measureRecord(circular)).toEqual({ ok: false, error: limitError('Record is not serialisable JSON') })
    let deep: unknown = 0
    for (let index = 0; index < 20000; index += 1) deep = [deep]
    expect(measureRecord(deep)).toEqual({
      ok: false,
      error: limitError('Record is nested too deeply', LIMITS.maxRecordDepth),
    })
    const record = { title: 'x' }
    const bytes = new TextEncoder().encode(JSON.stringify(record)).length
    let walked = false
    expect(gateRecord(record, bytes, () => {
      walked = true
      return 7
    })).toEqual({ errors: [], value: 7 })
    expect(walked).toBe(true)
    walked = false
    expect(gateRecord(record, bytes - 1, () => {
      walked = true
      return 7
    })).toEqual({ errors: [limitError('Record is too large', bytes - 1)] })
    expect(walked).toBe(false)
  })

  it('names unsafe keys inside arrays and objects', () => {
    const row = Object.create(null) as Record<string, unknown>
    Object.defineProperty(row, '__proto__', { value: 1, enumerable: true })
    const proto = Object.create(null) as Record<string, unknown>
    Object.defineProperty(proto, 'prototype', { value: 1, enumerable: true })
    expect(unsafeErrors({ rows: [row, proto], title: 'ok' })).toEqual([
      {
        pointer: '/rows/1/prototype',
        keyword: 'unsafeKey',
        message: 'This field name is not allowed',
        params: { key: 'prototype' },
      },
      {
        pointer: '/rows/0/__proto__',
        keyword: 'unsafeKey',
        message: 'This field name is not allowed',
        params: { key: '__proto__' },
      },
    ])
    expect(unsafeErrors({ 'a.b': 1, 'c[0]': 2 })).toEqual([])
  })
})

describe('mutation pins: visibility, tokens, and writes', () => {
  it('matches visibility atoms, including -0 and groups', () => {
    const record = { qty: 0, flag: false, name: '', tags: [], title: 'A', nested: { ok: true } }
    expect(matchesAtom({ pointer: '/qty', op: 'eq', value: -0 }, record)).toBe(true)
    expect(matchesAtom({ pointer: '/qty', op: 'eq', value: 1 }, record)).toBe(false)
    expect(matchesAtom({ pointer: '/qty', op: 'eq', value: 0 }, { qty: 1 })).toBe(false)
    expect(matchesAtom({ pointer: '/qty', op: 'eq', value: '0' }, record)).toBe(false)
    expect(matchesAtom({ pointer: '/qty', op: 'ne', value: 1 }, record)).toBe(true)
    expect(matchesAtom({ pointer: '/qty', op: 'ne', value: 0 }, record)).toBe(false)
    expect(matchesAtom({ pointer: '/name', op: 'empty' }, record)).toBe(true)
    expect(matchesAtom({ pointer: '/missing', op: 'empty' }, record)).toBe(true)
    expect(matchesAtom({ pointer: '/flag', op: 'empty' }, { flag: null })).toBe(true)
    expect(matchesAtom({ pointer: '/flag', op: 'empty' }, record)).toBe(false)
    expect(matchesAtom({ pointer: '/tags', op: 'empty' }, record)).toBe(true)
    expect(matchesAtom({ pointer: '/tags', op: 'filled' }, record)).toBe(false)
    expect(matchesAtom({ pointer: '/title', op: 'filled' }, record)).toBe(true)
    expect(matchesAtom({ pointer: '/title', op: 'in', value: ['B', 'A'] }, record)).toBe(true)
    expect(matchesAtom({ pointer: '/title', op: 'in', value: ['B'] }, record)).toBe(false)
    expect(matchesAtom({ pointer: '/title', op: 'in', value: 'A' }, record)).toBe(false)
    expect(matchesAtom({ pointer: '/title', op: 'nope' as 'eq', value: ['A'] }, record)).toBe(false)
    expect(isVisible(undefined, record, false)).toBe(true)
    expect(isVisible({ pointer: '/title', op: 'eq', value: 'Z' }, record, true)).toBe(true)
    expect(isVisible({ all: [{ pointer: '/title', op: 'eq', value: 'A' }, { pointer: '/qty', op: 'eq', value: 1 }] }, record, false)).toBe(false)
    expect(isVisible({ all: [{ pointer: '/title', op: 'eq', value: 'A' }, { pointer: '/flag', op: 'eq', value: false }] }, record, false)).toBe(true)
    expect(isVisible({ any: [{ pointer: '/title', op: 'eq', value: 'A' }, { pointer: '/qty', op: 'eq', value: 1 }] }, record, false)).toBe(true)
    expect(isVisible({ any: [{ pointer: '/title', op: 'eq', value: 'Z' }, { pointer: '/qty', op: 'eq', value: 1 }] }, record, false)).toBe(false)
    expect(isVisible({ pointer: '/title', op: 'eq', value: 'A' }, record, false)).toBe(true)
  })

  it('encodes pointer characters and writes through arrays and stars', () => {
    expect(controlToken('')).toBe('')
    expect(controlToken('/Ab0')).toBe('_2f_Ab0')
    expect(controlToken('09AZaz')).toBe('09AZaz')
    expect(controlToken('/: @[`{')).toBe('_2f__3a__20__40__5b__60__7b_')
    const record: { box: { city?: string }; lines: ({ sku?: string } | string)[]; title?: string } = {
      box: { city: 'old' },
      lines: [{ sku: 'A' }],
    }
    writePath(record, '/title', 'Hello')
    writePath(record, '/box/*/city', 'Riverside')
    writePath(record, '/lines/0/sku', 'B')
    expect(record.title).toBe('Hello')
    expect(record.box.city).toBe('Riverside')
    expect(record.lines[0]).toEqual({ sku: 'B' })
    expect(Object.getOwnPropertyDescriptor(record, 'title')).toMatchObject({ enumerable: true, writable: true, configurable: true, value: 'Hello' })
    expect(readPath(record, '/box/city')).toBe('Riverside')
    expect(readPath(record, '/missing')).toBeUndefined()
    const empty: Record<string, unknown> = {}
    writePath(empty, '/address/city', 'Riverside')
    expect(empty).toEqual({})
    deletePath(record, '/title')
    expect(record.title).toBeUndefined()
    expect(concretePointer('/*', 3)).toBe('/3')
    expect(concretePointer('/items/*/name', 2)).toBe('/items/2/name')
    expect(concretePointer('/name', 4)).toBe('/name')
    writePath(record, '/box/city', undefined)
    expect(record.box).toEqual({})
    expect(writePath(null as unknown as Record<string, unknown>, '/title', 'x')).toBeUndefined()
    const blank: Record<string, unknown> = { title: 'keep' }
    writePath(blank, '', 'nope')
    expect(blank).toEqual({ title: 'keep' })
    const primitive = { lines: ['A'] }
    writePath(primitive, '/lines/0', 'B')
    expect(primitive.lines[0]).toBe('B')
    writePath(primitive, '/lines/0/sku', 'Z')
    expect(primitive.lines).toEqual(['B'])
  })
})
