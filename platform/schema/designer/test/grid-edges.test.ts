import { describe, expect, it } from 'vitest'
import { assessGrid } from '../src/assess.js'
import { exportGridJson, importGrid } from '../src/io.js'
import {
  addTagRule,
  blankGrid,
  placeColumn,
  removeColumn,
  removeTagRule,
  reorderColumns,
  setCard,
  setColumnAlign,
  setColumnDisplay,
  setColumnFlag,
  setColumnLabel,
  setColumnOption,
  setColumnPin,
  setColumnWidth,
  setRowKey,
  setThresholds,
  shiftColumn,
} from '../src/grid-mutate.js'
import { columnsOf, offeredDisplays, railOf, sampleRows, schemaAt, suggestedValues } from '../src/grid-view.js'
import type { GridDesignerDoc } from '../src/types.js'

function doc(): GridDesignerDoc {
  const next = blankGrid()
  const properties = next.dataSchema.properties as Record<string, unknown>
  properties.city = { type: 'string', title: '  City  ' }
  properties.qty = { type: 'number', title: 'Qty' }
  properties.lines = { type: 'array', items: { type: 'object', properties: { sku: { type: 'string', title: 'SKU' } } } }
  return next
}

function idOf(current: GridDesignerDoc, pointer: string): string {
  const column = columnsOf(current).find((item) => item.pointer === pointer)
  if (!column) throw new Error(pointer)
  return column.id
}

describe('grid edit edges', () => {
  it('reports a host display that shadows a built-in', () => {
    const state = assessGrid(blankGrid(), {
      dirty: false,
      displays: ['text'],
      extensions: [{ name: 'text', kind: 'display' }],
    })
    expect(state.valid).toBe(false)
    expect(state.errors.some((error) => error.message.includes('shadows'))).toBe(true)
  })

  it('rejects edits that would hide a problem and keeps unknown column values on export', () => {
    const placed = placeColumn(doc(), '/city')
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const city = idOf(placed.doc, '/city')
    expect(placeColumn(placed.doc, '/city').ok).toBe(false)
    expect(placeColumn(placed.doc, '/missing').ok).toBe(false)
    expect(placeColumn(placed.doc, '$age').ok).toBe(false)
    expect(placeColumn(placed.doc, '/qty').ok).toBe(true)
    const long = doc()
    ;(long.dataSchema.properties as Record<string, { title: string }>).city!.title = 'x'.repeat(81)
    expect(placeColumn(long, '/city').ok).toBe(false)
    expect(shiftColumn(placed.doc, city, -1).ok).toBe(false)
    expect(reorderColumns(placed.doc, city, city).ok).toBe(true)
    expect(removeColumn(placed.doc, 'nope').ok).toBe(false)
    expect(setColumnLabel(placed.doc, city, ' ').ok).toBe(false)
    expect(setColumnLabel(placed.doc, city, 'y'.repeat(81)).ok).toBe(false)
    expect(setColumnWidth(placed.doc, city, 1.5).ok).toBe(false)
    const cleared = setColumnWidth(placed.doc, city, undefined)
    expect(cleared.ok).toBe(true)
    if (cleared.ok) expect(columnsOf(cleared.doc)[0]?.width).toBeUndefined()
    expect(setColumnPin(placed.doc, city, undefined).ok).toBe(true)
    expect(setColumnFlag(placed.doc, city, 'hidden', false).ok).toBe(true)
    expect(setColumnAlign(placed.doc, city, undefined).ok).toBe(true)
    expect(setColumnDisplay(placed.doc, city, undefined).ok).toBe(true)
    expect(setColumnDisplay(placed.doc, city, 'text').ok).toBe(true)
    const select = placeColumn(placed.doc, '$select')
    expect(select.ok).toBe(true)
    if (select.ok) expect(setColumnDisplay(select.doc, idOf(select.doc, '$select'), 'text').ok).toBe(false)
    expect(setColumnOption(placed.doc, city, 'decimals', -1).ok).toBe(false)
    expect(setColumnOption(placed.doc, city, 'decimals', 1.2).ok).toBe(false)
    expect(setColumnOption(placed.doc, city, 'dateStyle', 'long').ok).toBe(false)
    expect(setColumnOption(placed.doc, city, 'tagFallback', 'hex').ok).toBe(false)
    expect(setThresholds(placed.doc, city, undefined).ok).toBe(true)
    expect(addTagRule(placed.doc, city, { match: true, tone: 'green' }).ok).toBe(true)
    expect(removeTagRule(placed.doc, city, 3).ok).toBe(false)
    const ruled = addTagRule(placed.doc, city, { match: 'Alpha', tone: 'red', label: 'A' })
    expect(ruled.ok).toBe(true)
    if (ruled.ok) expect(removeTagRule(ruled.doc, city, 0).ok).toBe(true)
    let many = placed.doc
    for (let index = 0; index < 30; index += 1) {
      const next = addTagRule(many, city, { match: `v${index}`, tone: 'neutral' })
      if (!next.ok) throw new Error(next.message)
      many = next.doc
    }
    expect(addTagRule(many, city, { match: 'overflow', tone: 'neutral' }).ok).toBe(false)
    expect(setRowKey(placed.doc, undefined).ok).toBe(true)
    expect(setCard(placed.doc, { title: 'missing', fields: [] }).ok).toBe(false)
    const qty = placeColumn(placed.doc, '/qty')
    expect(qty.ok).toBe(true)
    if (!qty.ok) return
    const ids = columnsOf(qty.doc).map((column) => column.id)
    expect(setCard(qty.doc, { title: ids[0] ?? '', subtitle: 'nope', fields: [] }).ok).toBe(false)
    expect(setCard(qty.doc, { title: ids[0] ?? '', fields: [...ids, ...ids, ...ids, ...ids] }).ok).toBe(false)
    const carded = setCard(qty.doc, { title: ids[0] ?? '', subtitle: ids[1], fields: [ids[0] ?? ''] })
    expect(carded.ok).toBe(true)
    if (carded.ok) expect(removeColumn(carded.doc, ids[1] ?? '').ok).toBe(false)
    const sorted = { ...qty.doc, gridLayout: { ...qty.doc.gridLayout, defaultSort: [{ pointer: '/qty', dir: 'asc' }, { pointer: '/city', dir: 'desc' }] } }
    const removedSort = removeColumn(sorted, idOf(sorted, '/qty'))
    expect(removedSort.ok).toBe(true)
    if (removedSort.ok) {
      expect(removedSort.doc.gridLayout.defaultSort).toEqual([{ pointer: '/city', dir: 'desc' }])
      expect(assessGrid(removedSort.doc, { dirty: false }).errors.filter((error) => error.message.includes('Sort does not use'))).toEqual([])
      const kept = { ...removedSort.doc, gridLayout: { ...removedSort.doc.gridLayout, defaultSort: [{ pointer: '/qty', dir: 'asc' }] } }
      expect(assessGrid(kept, { dirty: false }).errors.some((error) => error.message.includes('Sort does not use a column'))).toBe(true)
    }
    const broken = { ...placed.doc, gridLayout: { schemaVersion: 1, kind: 'grid', id: 'grid' } }
    expect(placeColumn(broken, '/city').ok).toBe(false)
    const dirty = { ...placed.doc, gridLayout: { ...placed.doc.gridLayout, columns: [null] } }
    expect(placeColumn(dirty as GridDesignerDoc, '/qty').ok).toBe(false)

    const held = placeColumn(doc(), '/qty')
    expect(held.ok).toBe(true)
    if (!held.ok) return
    ;(held.doc.gridLayout.columns as { id: string }[])[0]!.id = 'c_city'
    const collision = placeColumn(held.doc, '/city')
    expect(collision.ok).toBe(true)
    if (collision.ok) expect(columnsOf(collision.doc).map((column) => column.id)).toContain('c_city_2')

    const rich = placed.doc
    rich.gridLayout.defaultSort = []
    rich.gridLayout.card = { title: city, fields: [], 'x-host': { required: [] } }
    const column = (rich.gridLayout.columns as Record<string, unknown>[])[0]
    if (column) {
      column.tagRules = []
      column['x-host'] = { required: [] }
    }
    const exported = JSON.parse(exportGridJson(rich)) as { gridLayout: Record<string, unknown> }
    expect(exported.gridLayout.defaultSort).toBeUndefined()
    expect(exported.gridLayout.card).toEqual({ title: city, fields: [], 'x-host': { required: [] } })
    expect((exported.gridLayout.columns as Record<string, unknown>[])[0]?.['x-host']).toEqual({ required: [] })
    const rejected = importGrid(placed.doc, JSON.stringify({ dataSchema: placed.doc.dataSchema }))
    expect(rejected.applied).toBe(false)
    expect(rejected.errors[0]?.message).toBe('Import needs a Data Schema and a Grid Layout')
    expect(rejected.doc).toBe(placed.doc)
  })

  it('lists nested fields, suggestions, and only registered virtual columns', () => {
    const current = doc()
    expect(schemaAt(current.dataSchema, '/lines/*/sku')?.title).toBe('SKU')
    expect(schemaAt(current.dataSchema, '/__proto__')).toBeUndefined()
    const nested = placeColumn(current, '/lines/sku')
    expect(nested.ok).toBe(false)
    const lines = placeColumn(current, '/lines')
    expect(lines.ok).toBe(true)
    const rail = railOf(current, [
      { id: '$status', label: 'Status' },
      { id: 'status', label: 'Bare' },
      { id: '$select', label: 'Again' },
    ])
    expect(rail.map((item) => item.pointer)).toEqual(['/city', '/qty', '/lines', '$select', '$actions', '$status'])
    const placedActions = placeColumn(current, '$actions')
    expect(placedActions.ok).toBe(true)
    if (placedActions.ok) expect(setColumnDisplay(placedActions.doc, idOf(placedActions.doc, '$actions'), 'text').ok).toBe(false)
    const builtin = assessGrid(current, { dirty: false, virtualColumns: [{ id: '$actions', label: 'Again' }] })
    expect(builtin.errors.some((error) => error.pointer === '$actions' && error.message.includes('built in'))).toBe(true)
    const values = suggestedValues(
      { enum: ['Alpha', 'Alpha', 2, { bad: true }, ...Array.from({ length: 40 }, (_, index) => `n${index}`) ] },
      '/city',
      [{ city: 'Alpha' }, { city: { nested: true } }, 'nope', { other: 1 }],
    )
    expect(values[0]).toBe('Alpha')
    expect(values).toHaveLength(30)
    expect(values.filter((value) => value === 'Alpha')).toHaveLength(1)
    expect(sampleRows(current.dataSchema, [{ city: 'Host' }, 'skip'])).toEqual([{ city: 'Host' }])
    expect(sampleRows({ type: 'string' }, undefined)).toEqual([])
    expect(offeredDisplays({}, [{ name: 'meter', appliesTo: ['number'] }])).toContain('text')
    expect(offeredDisplays({}, [{ name: 'meter', appliesTo: ['number'] }])).not.toContain('meter')
    const viewed = columnsOf({
      ...current,
      gridLayout: {
        ...current.gridLayout,
        columns: [
          { id: 'c', pointer: '/city', label: 'City', pin: null, align: 'end', hidden: true, tagRules: [{ match: { bad: true }, tone: 'green' }, { match: 'open', tone: 'teal' }], thresholds: { low: 'x' } },
          { id: 1 },
        ],
      },
    })
    expect(viewed).toHaveLength(1)
    expect(viewed[0]?.pin).toBeNull()
    expect(viewed[0]?.tagRules).toEqual([{ match: 'open', tone: 'teal' }])
    expect(viewed[0]?.thresholds).toBeUndefined()
  })
})
