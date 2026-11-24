import { validateDefinition } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, commitHistory } from '../src/history.js'
import { exportGridJson, importGrid, normalizeGrid } from '../src/io.js'
import {
  addTagRule,
  blankGrid,
  placeColumn,
  removeColumn,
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
import type { GridDesignerDoc } from '../src/types.js'

const virtuals = [{ id: '$status', label: 'Status', type: 'string' as const }]
const check = { designer: true, virtualColumns: ['$status'] }

function cityDoc(): GridDesignerDoc {
  const doc = blankGrid()
  const properties = doc.dataSchema.properties as Record<string, unknown>
  properties.city = { type: 'string', title: 'City', enum: ['Alpha', 'Beta'] }
  properties.qty = { type: 'string', title: 'Qty', pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$', 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } }
  properties.when = { type: 'string', format: 'date', title: 'When' }
  properties.flag = { type: 'boolean', title: 'Flag' }
  properties.score = { type: 'number', title: 'Score', minimum: 0, maximum: 1 }
  properties.supplier = {
    type: 'string',
    title: 'Supplier',
    'x-loomtiq': { lookup: { source: 'dataset:1', valueColumn: 'id' } },
  }
  return doc
}

function must<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error('message' in result ? String(result.message) : 'edit failed')
  return result as Extract<T, { ok: true }>
}

describe('grid document edits', () => {
  it('keeps host values on export and rejects an import that has errors', () => {
    const placed = must(placeColumn(cityDoc(), '/city'))
    const supplier = must(placeColumn(placed.doc, '/supplier'))
    const column = (supplier.doc.gridLayout.columns as { id: string; pointer: string }[]).find((item) => item.pointer === '/city')
    const payload = {
      dataSchema: {
        ...supplier.doc.dataSchema,
        allOf: [],
        properties: {
          ...(supplier.doc.dataSchema.properties as Record<string, unknown>),
          city: {
            type: 'string',
            title: 'City',
            enum: [],
            default: { notes: [], tag: {} },
            const: { notes: [] },
            examples: [[], { notes: [] }],
            'x-host': { tagRules: [], required: [], box: {}, nested: { required: [] } },
            'ui:options': { computed: [], label: {} },
          },
        },
      },
      gridLayout: {
        ...supplier.doc.gridLayout,
        columns: (supplier.doc.gridLayout.columns as Record<string, unknown>[]).map((item) =>
          item.pointer === '/city' ? { ...item, tagRules: [] } : item,
        ),
      },
    }
    const imported = importGrid(supplier.doc, JSON.stringify(payload), check)
    expect(imported.applied, imported.errors.map((error) => error.message).join('; ')).toBe(true)
    if (!imported.applied) return
    const exported = JSON.parse(exportGridJson(imported.doc)) as {
      dataSchema: { allOf: unknown; properties: { city: Record<string, unknown> } }
      gridLayout: { columns: Record<string, unknown>[] }
    }
    expect(exported.dataSchema.allOf).toEqual([])
    expect(exported.dataSchema.properties.city['x-host']).toEqual({ tagRules: [], required: [], box: {}, nested: { required: [] } })
    expect(exported.dataSchema.properties.city['ui:options']).toEqual({ computed: [], label: {} })
    expect(exported.dataSchema.properties.city.enum).toEqual([])
    expect(exported.dataSchema.properties.city.default).toEqual({ notes: [], tag: {} })
    expect(exported.dataSchema.properties.city.const).toEqual({ notes: [] })
    expect(exported.dataSchema.properties.city.examples).toEqual([[], { notes: [] }])
    expect(exported.gridLayout.columns.find((item) => item.pointer === '/city')).not.toHaveProperty('tagRules')
    expect(exportGridJson(normalizeGrid(imported.doc))).toBe(exportGridJson(imported.doc))

    const emptyAnyOf = importGrid(supplier.doc, JSON.stringify({ dataSchema: { ...supplier.doc.dataSchema, anyOf: [] }, gridLayout: supplier.doc.gridLayout }), check)
    expect(emptyAnyOf.applied).toBe(false)
    expect(emptyAnyOf.tier).toBe('C')
    expect(emptyAnyOf.errors.map((error) => error.message)).toContain('Keyword "anyOf" is not supported')
    expect(emptyAnyOf.doc).toBe(supplier.doc)
    const emptyOneOf = importGrid(supplier.doc, JSON.stringify({ dataSchema: { ...supplier.doc.dataSchema, oneOf: [] }, gridLayout: supplier.doc.gridLayout }), check)
    expect(emptyOneOf.applied).toBe(false)
    expect(emptyOneOf.tier).toBe('C')
    expect(emptyOneOf.errors.map((error) => error.message)).toContain('Keyword "oneOf" is not supported')
    expect(emptyOneOf.doc).toBe(supplier.doc)
    const extra = importGrid(
      supplier.doc,
      JSON.stringify({ dataSchema: supplier.doc.dataSchema, gridLayout: { ...supplier.doc.gridLayout, 'x-host': { tagRules: [] } } }),
      check,
    )
    expect(extra.applied).toBe(false)
    expect(extra.errors.length).toBeGreaterThan(0)
    expect(extra.errors.every((error) => error.message.length > 0)).toBe(true)
    expect(extra.doc).toBe(supplier.doc)
    expect(column?.id).toBeTruthy()
    const broken = importGrid(supplier.doc, '{', check)
    expect(broken.applied).toBe(false)
    expect(broken.errors[0]?.message).toBe('Import is not JSON')
    expect(broken.doc).toBe(supplier.doc)
  })

  it('writes only a display the field can use, and does not invent a lookup label', () => {
    const placed = must(placeColumn(cityDoc(), '/flag'))
    const flag = (placed.doc.gridLayout.columns as { id: string; display?: string }[])[0]
    expect(flag?.display).toBeUndefined()
    const illegal = setColumnDisplay(placed.doc, flag?.id ?? '', 'currency')
    expect(illegal.ok).toBe(false)
    if (!illegal.ok) expect(illegal.message).toContain('currency')
    expect(illegal.ok ? undefined : placed.doc.gridLayout).toBe(placed.doc.gridLayout)
    const supplier = must(placeColumn(cityDoc(), '/supplier'))
    const column = (supplier.doc.gridLayout.columns as { display?: string; labelColumn?: string }[])[0]
    expect(column?.display).toBe('lookup')
    expect(column).not.toHaveProperty('labelColumn')
    const caption = setColumnOption(supplier.doc, (supplier.doc.gridLayout.columns as { id: string }[])[0]?.id ?? '', 'caption', 'x')
    expect(caption.ok).toBe(false)
    if (!caption.ok) expect(caption.message).toBe('This option is not a Grid Layout column key')
  })

  it('edits column options, card fields, and row key without leaving an invalid layout', () => {
    let doc = must(placeColumn(cityDoc(), '/qty')).doc
    doc = must(placeColumn(doc, '/when')).doc
    doc = must(placeColumn(doc, '/score')).doc
    doc = must(placeColumn(doc, '$status', virtuals)).doc
    const ids = doc.gridLayout.columns as { id: string; pointer: string }[]
    const qty = ids.find((column) => column.pointer === '/qty')?.id ?? ''
    const when = ids.find((column) => column.pointer === '/when')?.id ?? ''
    const score = ids.find((column) => column.pointer === '/score')?.id ?? ''
    doc = must(setColumnLabel(doc, qty, 'Quantity')).doc
    doc = must(setColumnWidth(doc, qty, 120)).doc
    expect(setColumnWidth(doc, qty, 10).ok).toBe(false)
    doc = must(setColumnPin(doc, qty, 'left')).doc
    doc = must(setColumnFlag(doc, qty, 'sortable', true)).doc
    doc = must(setColumnAlign(doc, qty, 'end')).doc
    doc = must(setColumnDisplay(doc, qty, 'currency')).doc
    doc = must(setColumnOption(doc, qty, 'currency', 'USD')).doc
    doc = must(setColumnOption(doc, qty, 'decimals', 2)).doc
    expect(setColumnOption(doc, qty, 'currency', 'usd').ok).toBe(false)
    doc = must(setColumnDisplay(doc, when, 'date')).doc
    doc = must(setColumnOption(doc, when, 'dateStyle', 'iso')).doc
    doc = must(setColumnDisplay(doc, score, 'confidence')).doc
    doc = must(setThresholds(doc, score, { low: 0.7, mid: 0.85 })).doc
    expect(setThresholds(doc, score, { low: 0.9, mid: 0.2 }).ok).toBe(false)
    doc = must(setColumnDisplay(doc, ids.find((column) => column.pointer === '$status')?.id ?? '', 'badge', [], 'string')).doc
    const status = ids.find((column) => column.pointer === '$status')?.id ?? ''
    doc = must(addTagRule(doc, status, { match: 'open', tone: 'green', label: 'Open' })).doc
    expect(addTagRule(doc, status, { match: '', tone: 'green' }).ok).toBe(false)
    expect(addTagRule(doc, status, { match: 'open', tone: 'hex' }).ok).toBe(false)
    doc = must(setColumnOption(doc, status, 'tagFallback', 'auto')).doc
    doc = must(setRowKey(doc, '/qty')).doc
    expect(setRowKey(doc, '/missing').ok).toBe(false)
    doc = must(setCard(doc, { title: qty, subtitle: when, fields: [score] })).doc
    expect(removeColumn(doc, qty).ok).toBe(false)
    doc = must(setCard(doc, undefined)).doc
    doc = must(removeColumn(doc, score)).doc
    doc = must(shiftColumn(doc, when, -1)).doc
    expect(validateDefinition(doc, check).errors).toEqual([])
    let history = { past: [] as GridDesignerDoc[], present: doc, future: [] as GridDesignerDoc[] }
    for (let index = 0; index < HISTORY_LIMIT + 2; index += 1) {
      const next = must(setColumnLabel(history.present, qty, `Q${index}`))
      history = commitHistory(history, next.doc, (left, right) => JSON.stringify(left) === JSON.stringify(right))
    }
    expect(history.past).toHaveLength(HISTORY_LIMIT)
  })
})
