import { describe, expect, it } from 'vitest'
import { checkGridQuery, checkSavedView, LIMITS } from '../src/index.js'

const layout = {
  schemaVersion: 1,
  kind: 'grid',
  id: 'queue',
  rowKey: '/id',
  columns: [
    { id: 'c_po', pointer: '/poNumber', sortable: true },
    { id: 'c_sup', pointer: '/supplier', filterable: true },
    { id: 'c_lines', pointer: '/lines' },
  ],
}

const page = { size: 50 }

describe('grid query', () => {
  it('rejects sort and filter on columns the layout does not allow', () => {
    const value = '<script>alert(1)</script>'
    const query = {
      page,
      sort: [{ pointer: '/lines', dir: 'asc' as const }],
      filters: [
        { pointer: '/poNumber', op: 'contains' as const, value },
        { pointer: '/missing', op: 'eq' as const, value: 'x' },
      ],
    }
    const errors = checkGridQuery(layout, query)
    expect(errors.map((error) => error.message)).toEqual([
      'Sort is not allowed on /lines',
      'Filter is not allowed on /poNumber',
      'Filter column /missing is not in the layout',
    ])
    expect(query.filters[0]?.value).toBe(value)

    const allowed = checkGridQuery(layout, {
      page,
      sort: [{ pointer: '/poNumber', dir: 'desc' }],
      filters: [{ pointer: '/supplier', op: 'eq', value }],
    })
    expect(allowed).toEqual([])
  })
})

describe('S-6 grid query', () => {
  it('names an unsafe key at the top level and nested in a filter', () => {
    const top = JSON.parse('{"__proto__":1,"page":{"size":1},"sort":[],"filters":[]}') as unknown
    const topErrors = checkGridQuery(layout, top)
    expect(topErrors.map((error) => error.keyword)).toContain('unsafeKey')
    expect(topErrors.find((error) => error.keyword === 'unsafeKey')?.params.key).toBe('__proto__')

    const nested = {
      page,
      sort: [],
      filters: [{ pointer: '/supplier', op: 'eq', value: JSON.parse('{"constructor":1}') }],
    }
    const nestedErrors = checkGridQuery(layout, nested)
    expect(nestedErrors.find((error) => error.keyword === 'unsafeKey')?.params.key).toBe('constructor')
  })
})

describe('S-7 grid query', () => {
  it('decides query size before the walk', () => {
    const hostile = JSON.parse('{"__proto__":1,"page":{"size":1},"sort":[],"filters":[]}') as Record<string, unknown>
    hostile.pad = 'x'.repeat(80)
    const errors = checkGridQuery(layout, hostile, { maxBytes: 32 })
    expect(errors.map((error) => error.keyword)).toEqual(['limit'])
    expect(errors[0]?.message).toBe('Query is too large')
  })
})

describe('saved views', () => {
  it('rejects a view that sorts a locked column or names an unknown column', () => {
    const errors = checkSavedView(layout, {
      id: 'bad',
      name: 'Bad',
      scope: 'personal',
      query: { sort: [{ pointer: '/lines', dir: 'asc' }], filters: [] },
      columns: { order: ['c_po'], hidden: ['nope'], width: { c_po: 120 } },
    })
    expect(errors.some((error) => error.message === 'Sort is not allowed on /lines')).toBe(true)
    expect(errors.some((error) => error.message === 'Column order must list every column once')).toBe(true)
    expect(errors.some((error) => error.params.key === 'nope')).toBe(true)
  })
})

describe('grid query shape', () => {
  it('rejects an unknown key instead of dropping it', () => {
    const query = { page, sort: [], filters: [], host: true }
    const errors = checkGridQuery(layout, query)
    expect(errors.some((error) => error.params.key === 'host')).toBe(true)
    expect(query.host).toBe(true)
    expect(LIMITS.maxRecordBytes).toBeGreaterThan(0)
  })

  it('rejects a query that is not a bounded object of literal filters', () => {
    expect(checkGridQuery(layout, undefined)[0]?.message).toBe('Query must be an object')
    expect(checkGridQuery(layout, [])[0]?.message).toBe('Query must be an object')
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(checkGridQuery(layout, cycle)[0]?.message).toBe('Query is not serialisable JSON')
    let deep: unknown = { page, sort: [], filters: [] }
    for (let index = 0; index < 40; index += 1) deep = { child: deep }
    expect(checkGridQuery(layout, deep)[0]?.message).toBe('Query is nested too deeply')
    expect(checkGridQuery(layout, { page, sort: [{ pointer: '/nope', dir: 'asc' }], filters: [] })[0]?.message).toBe(
      'Sort column /nope is not in the layout',
    )
    expect(checkGridQuery({ schemaVersion: 1 }, { page, sort: [], filters: [] })[0]?.message).toBe('Grid Layout is not valid')
    expect(checkGridQuery({ pad: 'x'.repeat(LIMITS.maxSchemaBytes) }, { page, sort: [], filters: [] })[0]?.message).toBe(
      'Grid Layout is too large',
    )
    const values = checkGridQuery(layout, {
      page,
      sort: [],
      filters: [
        { pointer: '/supplier', op: 'empty', value: 1 },
        { pointer: '/supplier', op: 'eq' },
        { pointer: '/supplier', op: 'in', value: [{ nested: true }] },
        { pointer: '/supplier', op: 'contains', value: Number.NaN },
      ],
    })
    expect(values.map((error) => error.message)).toEqual([
      'Filter empty does not take a value',
      'Filter value is required',
      'Filter in accepts 1 to 50 text, number, or boolean values',
      'Filter value must be text, a number, or a boolean',
    ])
    expect(checkGridQuery(layout, { page, sort: [], filters: [], q: 'x'.repeat(201) })[0]?.message).toContain('200')
    expect(
      checkGridQuery(layout, {
        page,
        sort: [],
        filters: [
          { pointer: '/supplier', op: 'filled' },
          { pointer: '/supplier', op: 'in', value: ['a', 1, false] },
          { pointer: '/supplier', op: 'eq', value: false },
        ],
      }),
    ).toEqual([])
    expect(
      checkSavedView(layout, {
        id: 'ok',
        name: 'Ok',
        scope: 'shared',
        query: { sort: [], filters: [{ pointer: '/supplier', op: 'empty' }] },
        columns: { order: ['c_lines', 'c_po', 'c_sup'], hidden: ['c_lines'], width: { c_po: 80, other: 90 } },
      }).some((error) => error.params.key === 'other'),
    ).toBe(true)
  })
})
