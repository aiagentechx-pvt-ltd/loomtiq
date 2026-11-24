import { gridLayoutSchema, type SavedView } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import { schemaAt } from '../src/columns.js'
import { countAt, countLabel } from '../src/count.js'
import { commandFor } from '../src/keyboard.js'
import { matchesText, rowHaystack, toGridQuery } from '../src/query.js'
import { readRowId } from '../src/row-key.js'
import { selectedIdsOf, selectionRecord } from '../src/selection.js'
import { validateGrid } from '../src/validate.js'
import { planSavedView, viewQueryFrom } from '../src/views.js'

const MONEY_PATTERN = '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$'
const QTY_PATTERN = '^(0|[1-9][0-9]*)(\\.[0-9]{1,3})?$'

const dataSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  'x-loomtiq': { version: 1 },
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    pieces: { type: 'array', title: 'Pieces', items: { type: 'object', properties: { tag: { type: 'string' } } } },
    inspected: { type: 'boolean', title: 'Inspected' },
    weight: { type: ['number', 'null'], title: 'Weight' },
    packed: { type: 'string', format: 'date', title: 'Packed' },
    line: { type: 'string', enum: ['North', 'South'] },
    yarn: { type: 'string', title: 'Yarn', 'x-loomtiq': { lookup: { source: 'dataset:yarns', valueColumn: 'code' } } },
    price: { type: 'string', pattern: MONEY_PATTERN, title: 'Price', 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } },
    qty: { type: 'string', pattern: QTY_PATTERN, title: 'Quantity', 'x-loomtiq': { type: 'decimal', scale: 3, signed: false } },
    note: { type: ['null'], title: '' },
  },
}

function gridLayout(columns: Record<string, unknown>[]) {
  return { schemaVersion: 1, kind: 'grid', id: 'batch', rowKey: '/id', columns }
}

describe('column models from the Data Schema', () => {
  it('infers display, label, and alignment for each field kind', () => {
    const result = validateGrid(
      dataSchema,
      gridLayout([
        { id: 'pieces', pointer: '/pieces' },
        { id: 'inspected', pointer: '/inspected' },
        { id: 'weight', pointer: '/weight' },
        { id: 'packed', pointer: '/packed' },
        { id: 'line', pointer: '/line' },
        { id: 'yarn', pointer: '/yarn', labelColumn: 'name' },
        { id: 'price', pointer: '/price' },
        { id: 'qty', pointer: '/qty' },
        { id: 'note', pointer: '/note' },
        { id: 'tags', pointer: '/pieces/*/tag' },
      ]),
      [],
    )
    if (!result.ok) throw new Error(result.messages.join('; '))
    const summary = result.columns.map((model) => [model.id, model.display, model.label, model.align])
    expect(summary).toEqual([
      ['pieces', 'count', 'Pieces', 'start'],
      ['inspected', 'badge', 'Inspected', 'start'],
      ['weight', 'number', 'Weight', 'end'],
      ['packed', 'date', 'Packed', 'start'],
      ['line', 'tag', 'line', 'start'],
      ['yarn', 'lookup', 'Yarn', 'start'],
      ['price', 'currency', 'Price', 'end'],
      ['qty', 'number', 'Quantity', 'end'],
      ['note', 'text', 'note', 'start'],
      ['tags', 'text', 'tag', 'start'],
    ])
    const price = result.columns.find((model) => model.id === 'price')
    expect(price?.decimal).toEqual({ kind: 'money', scale: 2, signed: true })
    expect(price?.currency).toBe('USD')
    expect(result.columns.find((model) => model.id === 'qty')?.decimal).toEqual({ kind: 'decimal', scale: 3, signed: false })
    expect(result.columns.find((model) => model.id === 'yarn')?.lookup).toEqual({ source: 'dataset:yarns', valueColumn: 'code', labelColumn: 'name' })
  })

  it('reports the first problem of a layout that is not a grid layout', () => {
    const result = validateGrid(dataSchema, { schemaVersion: 1, kind: 'form' }, [])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.messages).toEqual(['Invalid input: expected "grid"'])
  })

  it('walks only own schema properties and array items', () => {
    const items = { type: 'array', items: { type: 'object', properties: { tag: { type: 'string', title: 'Tag' } } } }
    expect(schemaAt({ properties: { pieces: items } }, '/pieces/*/tag')).toEqual({ type: 'string', title: 'Tag' })
    expect(schemaAt({ properties: { pieces: items } }, 'pieces')).toBeUndefined()
    expect(schemaAt({ properties: { pieces: { type: 'array' } } }, '/pieces/*')).toBeUndefined()
    expect(schemaAt({ properties: { pieces: 'array' } }, '/pieces/name')).toBeUndefined()
    const accessor = {}
    Object.defineProperty(accessor, 'pieces', { get: () => ({ type: 'string' }), enumerable: true })
    expect(schemaAt({ properties: accessor }, '/pieces')).toBeUndefined()
  })
})

describe('counts', () => {
  it('sums arrays behind a wildcard and says when nothing countable is there', () => {
    expect(countAt({ lines: [{ pieces: [1, 2] }, { pieces: [3] }] }, '/lines/*/pieces')).toBe(3)
    expect(countAt({ lines: [{ pieces: [1, 2] }, { pieces: 'many' }] }, '/lines/*/pieces')).toBe(2)
    expect(countAt({ lines: [{ pieces: 'many' }] }, '/lines/*/pieces')).toBeNull()
    expect(countAt({ lines: 'all' }, '/lines/*/pieces')).toBeNull()
    expect(countAt({ lines: null }, '/lines/*/pieces')).toBe(0)
    expect(countAt({ lines: [{ pieces: null }] }, '/lines/*/pieces')).toBe(0)
    expect(countAt({ lines: [null] }, '/lines/*/pieces')).toBe(0)
    expect(countAt({ lines: [7] }, '/lines/*/pieces')).toBeNull()
    expect(countAt({ lines: [] }, 'lines')).toBeNull()
    expect(countAt({}, '/lines')).toBe(0)
  })

  it('uses the singular for one item', () => {
    expect(countLabel(1, 'Batteries')).toBe('1 battery')
    expect(countLabel(1, 'Boxes')).toBe('1 box')
    expect(countLabel(1, 'Pieces')).toBe('1 piece')
    expect(countLabel(1, 'Status')).toBe('1 status')
    expect(countLabel(1, 'Days')).toBe('1 day')
    expect(countLabel(2, '')).toBe('2 items')
  })
})

describe('keyboard commands', () => {
  it('maps each documented key and ignores modified keys', () => {
    expect(commandFor('k')).toEqual({ type: 'move', delta: -1 })
    expect(commandFor('ArrowUp')).toEqual({ type: 'move', delta: -1 })
    expect(commandFor('j')).toEqual({ type: 'move', delta: 1 })
    expect(commandFor('ArrowLeft')).toEqual({ type: 'move-col', delta: -1 })
    expect(commandFor('Home')).toEqual({ type: 'home' })
    expect(commandFor('End')).toEqual({ type: 'end' })
    expect(commandFor('Enter')).toEqual({ type: 'open' })
    expect(commandFor(' ')).toEqual({ type: 'toggle' })
    expect(commandFor('/')).toEqual({ type: 'search' })
    expect(commandFor('?')).toEqual({ type: 'help' })
    expect(commandFor('Escape')).toEqual({ type: 'clear' })
    expect(commandFor('A')).toEqual({ type: 'actions' })
    expect(commandFor('x')).toEqual({ type: 'ignore' })
    expect(commandFor('j', { metaKey: true })).toEqual({ type: 'ignore' })
  })
})

describe('saved view plans', () => {
  const layout = gridLayoutSchema.parse(
    gridLayout([
      { id: 'c_line', pointer: '/line', sortable: true, filterable: true },
      { id: 'c_yarn', pointer: '/yarn', sortable: true, filterable: true },
    ]),
  )
  const both = [
    { id: 'c_line', pointer: '/line' },
    { id: 'c_yarn', pointer: '/yarn' },
  ]

  it('refuses a view whose column the runtime column list does not carry', () => {
    const sorted: SavedView = { id: 'v', name: 'V', scope: 'personal', query: { sort: [{ pointer: '/yarn', dir: 'asc' }], filters: [] } }
    expect(planSavedView('server', layout, [both[0]!], sorted)).toEqual({ ok: false, messages: ['Sort column /yarn is not in the layout'] })
    const filtered: SavedView = { id: 'v', name: 'V', scope: 'personal', query: { sort: [], filters: [{ pointer: '/yarn', op: 'contains', value: 'x' }] } }
    expect(planSavedView('server', layout, [both[0]!], filtered)).toEqual({ ok: false, messages: ['Filter column /yarn is not in the layout'] })
  })

  it('keeps a filter without a value in the server query and out of the client filters', () => {
    const view: SavedView = {
      id: 'v',
      name: 'V',
      scope: 'shared',
      query: { sort: [{ pointer: '/line', dir: 'desc' }], filters: [{ pointer: '/yarn', op: 'empty' }] },
    }
    const planned = planSavedView('server', layout, both, view)
    if (!planned.ok) throw new Error(planned.messages.join('; '))
    expect(planned.plan.query).toEqual({ page: { size: 50 }, sort: [{ pointer: '/line', dir: 'desc' }], filters: [{ pointer: '/yarn', op: 'empty' }] })
    expect(planned.plan.columnFilters).toEqual([])
    expect(planned.plan.sorting).toEqual([{ id: 'c_line', desc: true }])
    expect(planned.plan.globalFilter).toBe('')
    expect(planned.plan.columns).toBeUndefined()
    expect(viewQueryFrom(planned.plan.query)).toEqual({ sort: [{ pointer: '/line', dir: 'desc' }], filters: [{ pointer: '/yarn', op: 'empty' }] })
    expect(viewQueryFrom({ ...planned.plan.query, q: 'cartons' }).q).toBe('cartons')
  })
})

describe('query helpers', () => {
  it('searches only shown columns and treats a blank search as a match', () => {
    const columns = validateGrid(dataSchema, gridLayout([{ id: 'line', pointer: '/line' }, { id: 'yarn', pointer: '/yarn', hidden: true }]), [])
    if (!columns.ok) throw new Error(columns.messages.join('; '))
    const haystack = rowHaystack({ line: 'North', yarn: 'Standard mix' }, columns.columns, {})
    expect(haystack.trim()).toBe('north')
    expect(matchesText(haystack, '   ')).toBe(true)
    expect(toGridQuery(columns.layout, columns.columns, [{ id: 'gone', desc: false }], [], 42)).toEqual({
      page: { size: 50 },
      sort: [{ pointer: 'gone', dir: 'asc' }],
      filters: [],
    })
  })

  it('reads row ids and selections as data', () => {
    expect(readRowId('/id', { name: 'no id' })).toBe('')
    expect(readRowId('/id', { id: 7 })).toBe('7')
    const selection = selectionRecord(['__proto__', 'r1'])
    expect(selectedIdsOf(selection)).toEqual(['__proto__', 'r1'])
    expect(selectedIdsOf({ r1: true, r2: false })).toEqual(['r1'])
    expect(selectedIdsOf(null)).toEqual([])
  })
})
