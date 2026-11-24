import { describe, expect, it } from 'vitest'
import {
  addTagRule,
  blankGrid,
  placeColumn,
  removeColumn,
  removeTagRule,
  reorderColumns,
  setCard,
  setColumnDisplay,
  setColumnOption,
  setRowKey,
  shiftColumn,
  type GridEdit,
} from '../src/grid-mutate.js'
import { columnsOf, railOf, sampleRows, schemaAt, suggestedValues } from '../src/grid-view.js'
import { exportGridJson, importGrid, normalizeGrid } from '../src/io.js'
import type { GridDesignerDoc } from '../src/types.js'

function unwrap(result: GridEdit): GridDesignerDoc {
  if (!result.ok) throw new Error(result.message)
  return result.doc
}

function rejected(result: GridEdit): string {
  if (result.ok) throw new Error('The edit was accepted')
  return result.message
}

function batchGrid(): GridDesignerDoc {
  const doc = blankGrid('batches')
  doc.dataSchema.properties = {
    id: { type: 'string', title: 'Id' },
    line: { type: 'string', title: 'Line', enum: ['North', 'South'] },
    pieces: { type: 'integer' },
    cell: { type: 'object', properties: { bay: { type: 'string', title: 'Bay' }, deep: { type: 'object', properties: {} } } },
    fabrics: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' } } } },
  }
  return ['/id', '/line', '/pieces', '$select'].reduce((current, pointer) => unwrap(placeColumn(current, pointer)), doc)
}

function ids(doc: GridDesignerDoc): string[] {
  return columnsOf(doc).map((column) => column.id)
}

describe('grid column edits', () => {
  it('places, moves, and removes columns and refuses columns that are not there', () => {
    const doc = batchGrid()
    expect(columnsOf(doc).map((column) => [column.id, column.label])).toEqual([
      ['c_id', 'Id'],
      ['c_line', 'Line'],
      ['c_pieces', 'pieces'],
      ['c_select', 'Select'],
    ])
    expect(rejected(placeColumn(doc, '/line'))).toBe('This column is already in the grid')
    expect(rejected(placeColumn(doc, '/bay'))).toBe('This column is not in the Data Schema')
    expect(rejected(placeColumn(doc, '$age'))).toBe('This virtual column is not registered')
    expect(ids(unwrap(placeColumn(doc, '/cell/bay')))).toContain('c_cell_bay')
    expect(ids(unwrap(placeColumn(doc, '$actions')))).toContain('c_actions')

    expect(rejected(shiftColumn(doc, 'c_none', 1))).toBe('This column is not in the grid')
    expect(rejected(shiftColumn(doc, 'c_id', -1))).toBe('This column cannot move that way')
    expect(ids(unwrap(shiftColumn(doc, 'c_id', 1)))).toEqual(['c_line', 'c_id', 'c_pieces', 'c_select'])
    expect(rejected(reorderColumns(doc, 'c_id', 'c_none'))).toBe('This column is not in the grid')
    expect(unwrap(reorderColumns(doc, 'c_id', 'c_id'))).toBe(doc)
    expect(ids(unwrap(reorderColumns(doc, 'c_select', 'c_id')))).toEqual(['c_select', 'c_id', 'c_line', 'c_pieces'])

    expect(rejected(removeColumn(doc, 'c_none'))).toBe('This column is not in the grid')
    const carded = unwrap(setCard(doc, { title: 'c_id', fields: ['c_line'] }))
    expect(rejected(removeColumn(carded, 'c_line'))).toBe('Clear the card field that uses this column first')
    const sorted: GridDesignerDoc = {
      ...doc,
      gridLayout: { ...doc.gridLayout, defaultSort: [{ pointer: '/line', dir: 'asc' }, { pointer: '/id', dir: 'desc' }] },
    }
    expect(unwrap(removeColumn(sorted, 'c_line')).gridLayout.defaultSort).toEqual([{ pointer: '/id', dir: 'desc' }])
    expect(unwrap(removeColumn(sorted, 'c_pieces')).gridLayout.defaultSort).toEqual(sorted.gridLayout.defaultSort)
    const onlyShed: GridDesignerDoc = { ...doc, gridLayout: { ...doc.gridLayout, defaultSort: [{ pointer: '/line', dir: 'asc' }] } }
    expect(unwrap(removeColumn(onlyShed, 'c_line')).gridLayout).not.toHaveProperty('defaultSort')
    expect(unwrap(removeColumn(doc, 'c_line')).gridLayout).not.toHaveProperty('defaultSort')
  })

  it('refuses every edit while the layout columns are missing or malformed', () => {
    const missing: GridDesignerDoc = { dataSchema: batchGrid().dataSchema, gridLayout: { schemaVersion: 1, kind: 'grid', id: 'batches' } }
    const malformed: GridDesignerDoc = { ...missing, gridLayout: { ...missing.gridLayout, columns: ['c_id'] } }
    for (const doc of [missing, malformed]) {
      expect(rejected(placeColumn(doc, '/id'))).toBe('Grid Layout columns are missing')
      expect(rejected(removeColumn(doc, 'c_id'))).toBe('Grid Layout columns are missing')
      expect(rejected(shiftColumn(doc, 'c_id', 1))).toBe('Grid Layout columns are missing')
      expect(rejected(reorderColumns(doc, 'c_id', 'c_line'))).toBe('Grid Layout columns are missing')
      expect(rejected(setCard(doc, undefined))).toBe('Grid Layout columns are missing')
      expect(rejected(setColumnOption(doc, 'c_id', 'decimals', 2))).toBe('Grid Layout columns are missing')
    }
    const notObject = { dataSchema: missing.dataSchema, gridLayout: 'grid' } as unknown as GridDesignerDoc
    expect(rejected(setRowKey(notObject, undefined))).toBe('Grid Layout must be an object')
    expect(columnsOf(missing)).toEqual([])
  })

  it('checks column options, displays, colour rules, row key, and card fields', () => {
    const doc = batchGrid()
    const options: [string, unknown, string][] = [
      ['width', 120, 'This option is not a Grid Layout column key'],
      ['decimals', -1, 'Decimals must be a whole number from 0'],
      ['currency', 'usd', 'Currency must be a 3-letter ISO code'],
      ['dateStyle', 'long', 'Date style must be medium, iso, or dmy'],
      ['tagFallback', 'gold', 'Tone must be one of the closed list'],
    ]
    for (const [key, value, message] of options) {
      expect(rejected(setColumnOption(doc, 'c_pieces', key, value))).toBe(message)
    }
    const fallback = unwrap(setColumnOption(doc, 'c_line', 'tagFallback', 'auto'))
    expect(columnsOf(fallback)[1]?.tagFallback).toBe('auto')
    expect(columnsOf(unwrap(setColumnOption(fallback, 'c_line', 'tagFallback', ''))).at(1)?.tagFallback).toBeUndefined()

    expect(rejected(setColumnDisplay(doc, 'c_select', 'text'))).toBe('Select has no display type')
    const actions = unwrap(placeColumn(doc, '$actions'))
    expect(rejected(setColumnDisplay(actions, 'c_actions', 'text'))).toBe('Actions has no display type')
    const orphan: GridDesignerDoc = { ...doc, dataSchema: { ...doc.dataSchema, properties: {} } }
    expect(rejected(setColumnDisplay(orphan, 'c_line', 'tag'))).toBe('This column is not in the Data Schema')
    expect(rejected(setColumnDisplay(doc, 'c_pieces', 'link'))).toBe('Display "link" does not apply to this field')
    const virtual = unwrap(placeColumn(doc, '$age', [{ id: '$age', label: 'Age', type: 'integer' }]))
    expect(columnsOf(unwrap(setColumnDisplay(virtual, 'c_age', 'number', [], 'integer'))).at(-1)?.display).toBe('number')
    expect(rejected(setColumnDisplay(virtual, 'c_age', 'sparkline'))).toBe('Display "sparkline" is not available')

    expect(rejected(addTagRule(doc, 'c_line', { match: ' ', tone: 'green' }))).toBe('A colour rule needs a value')
    expect(rejected(addTagRule(doc, 'c_line', { match: 'North', tone: 'gold' }))).toBe('Tone must be one of the closed list')
    expect(rejected(addTagRule(doc, 'c_line', { match: 'North', tone: 'green', label: '' }))).toBe('Label is longer than 80 characters')
    let ruled = doc
    for (let index = 0; index < 30; index += 1) ruled = unwrap(addTagRule(ruled, 'c_line', { match: `v${index}`, tone: 'green' }))
    expect(rejected(addTagRule(ruled, 'c_line', { match: 'more', tone: 'green' }))).toBe('Colour rules are limited to 30')
    expect(rejected(removeTagRule(doc, 'c_line', 0))).toBe('This colour rule is not on the column')
    expect(rejected(removeTagRule(ruled, 'c_line', 30))).toBe('This colour rule is not on the column')
    expect(columnsOf(unwrap(removeTagRule(ruled, 'c_line', 0)))[1]?.tagRules).toHaveLength(29)

    expect(rejected(setRowKey(doc, '/bay'))).toBe('This row key is not in the Data Schema')
    expect(unwrap(setRowKey(unwrap(setRowKey(doc, '/id')), undefined)).gridLayout).not.toHaveProperty('rowKey')
    expect(rejected(setCard(doc, { title: 'c_none', fields: [] }))).toBe('This card field is not a column')
    expect(rejected(setCard(doc, { title: 'c_id', subtitle: 'c_none', fields: [] }))).toBe('This card field is not a column')
    expect(rejected(setCard(doc, { title: 'c_id', fields: ['c_id', 'c_id', 'c_id', 'c_id', 'c_id', 'c_id', 'c_id'] }))).toBe('Card fields are limited to 6')
    expect(rejected(setCard(doc, { title: 'c_id', fields: ['c_none'] }))).toBe('This card field is not a column')
    const card = unwrap(setCard(doc, { title: 'c_id', subtitle: 'c_line', fields: ['c_pieces'] }))
    expect(card.gridLayout.card).toEqual({ title: 'c_id', fields: ['c_pieces'], subtitle: 'c_line' })
    expect(unwrap(setCard(card, undefined)).gridLayout).not.toHaveProperty('card')
  })
})

describe('grid views', () => {
  it('lists nested fields and registered virtual columns in the rail', () => {
    const doc = batchGrid()
    const rail = railOf(doc, [
      { id: '$age', label: 'Age', type: 'integer' },
      { id: 'age', label: 'Bad id' },
      { id: '$select', label: 'Duplicate select' },
    ])
    expect(rail.map((item) => [item.pointer, item.label, item.placed])).toEqual([
      ['/id', 'Id', true],
      ['/line', 'Line', true],
      ['/pieces', 'pieces', true],
      ['/cell/bay', 'Bay', false],
      ['/fabrics', 'fabrics', false],
      ['$select', 'Select', true],
      ['$actions', 'Actions', false],
      ['$age', 'Age', false],
    ])
  })

  it('reads schema pointers, suggestions, and sample rows defensively', () => {
    const schema = batchGrid().dataSchema
    expect(schemaAt(schema, 'line')).toBeUndefined()
    expect(schemaAt(schema, '/fabrics/*/name')).toEqual({ type: 'string' })
    expect(schemaAt(schema, '/line/*')).toBeUndefined()
    expect(schemaAt(schema, '/line/inner')).toBeUndefined()
    expect(schemaAt(schema, '/__proto__')).toBeUndefined()
    expect(schemaAt('schema', '/line')).toBeUndefined()
    const rows = [{ line: 'East' }, { line: 'North' }, 'junk', { cell: { bay: 'P1' } }, { cell: 'flat' }, { __proto__: { line: 'x' } }]
    expect(suggestedValues(schemaAt(schema, '/line'), '/line', rows)).toEqual(['North', 'South', 'East'])
    expect(suggestedValues(undefined, '/cell/bay', rows)).toEqual(['P1'])
    expect(suggestedValues(undefined, '/cell/__proto__', rows)).toEqual([])
    expect(suggestedValues(undefined, 'line', rows)).toEqual(['East', 'North'])
    const many = Array.from({ length: 40 }, (_, index) => ({ line: `S${index}` }))
    expect(suggestedValues(undefined, '/line', many)).toHaveLength(30)
    expect(sampleRows(schema, [{ line: 'North' }, 7])).toEqual([{ line: 'North' }])
    expect(sampleRows({ type: 'object' }, undefined)).toEqual([])
  })

  it('keeps host keys and drops empty rule lists when a grid is exported', () => {
    const doc = batchGrid()
    doc.gridLayout['x-host'] = { team: 'Demo Textiles' }
    doc.gridLayout.defaultSort = []
    doc.gridLayout.card = { title: 'c_id', fields: [], 'x-note': 1 }
    const columns = doc.gridLayout.columns as Record<string, unknown>[]
    columns[0] = { ...columns[0], tagRules: [], 'x-width-hint': 'wide' }
    const normal = normalizeGrid(doc)
    expect(normal.gridLayout).not.toHaveProperty('defaultSort')
    expect(normal.gridLayout['x-host']).toEqual({ team: 'Demo Textiles' })
    expect(normal.gridLayout.card).toEqual({ title: 'c_id', fields: [], 'x-note': 1 })
    expect((normal.gridLayout.columns as Record<string, unknown>[])[0]).toEqual({ id: 'c_id', pointer: '/id', label: 'Id', 'x-width-hint': 'wide' })
    const text = exportGridJson(doc)
    expect(JSON.parse(text)).toEqual(normal)
    expect(importGrid(doc, '[]').errors[0]?.message).toBe('Import needs a Data Schema and a Grid Layout')
    const odd = normalizeGrid({ dataSchema: doc.dataSchema, gridLayout: { ...doc.gridLayout, columns: ['loose'], card: 'none' } })
    expect(odd.gridLayout.columns).toEqual(['loose'])
    expect(odd.gridLayout.card).toBe('none')
  })
})
