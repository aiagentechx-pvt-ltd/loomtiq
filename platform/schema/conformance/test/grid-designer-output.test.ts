import fc from 'fast-check'
import { validateDefinition } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import {
  addTagRule,
  blankGrid,
  commitHistory,
  exportGridJson,
  importGrid,
  normalizeGrid,
  offeredDisplays,
  placeColumn,
  redoHistory,
  removeColumn,
  reorderColumns,
  schemaAt,
  setCard,
  setColumnDisplay,
  setColumnFlag,
  setColumnLabel,
  setColumnPin,
  setColumnWidth,
  setRowKey,
  shiftColumn,
  undoHistory,
  type GridDesignerDoc,
  type GridEdit,
  type History,
} from '../../designer/src/index.ts'

const pointers = ['/title', '/qty', '/when', '/lines', '/supplier', '/flag', '/score', '$status', '$select'] as const
const virtuals = [{ id: '$status', label: 'Status', type: 'string' as const }]
const definedOptions = { designer: true, virtualColumns: ['$status'] }

type Op =
  | { kind: 'place'; slot: number }
  | { kind: 'remove'; slot: number }
  | { kind: 'shift'; slot: number; direction: -1 | 1 }
  | { kind: 'reorder'; from: number; to: number }
  | { kind: 'label'; slot: number }
  | { kind: 'width'; slot: number; width: number }
  | { kind: 'pin'; slot: number }
  | { kind: 'flag'; slot: number }
  | { kind: 'display'; slot: number; pick: number }
  | { kind: 'rule'; slot: number }
  | { kind: 'card'; slot: number }
  | { kind: 'rowKey' }
  | { kind: 'undo' }
  | { kind: 'redo' }

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('place' as const), slot: fc.nat(8) }),
  fc.record({ kind: fc.constant('remove' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('shift' as const), slot: fc.nat(6), direction: fc.constantFrom(-1 as const, 1 as const) }),
  fc.record({ kind: fc.constant('reorder' as const), from: fc.nat(6), to: fc.nat(6) }),
  fc.record({ kind: fc.constant('label' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('width' as const), slot: fc.nat(6), width: fc.integer({ min: 60, max: 480 }) }),
  fc.record({ kind: fc.constant('pin' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('flag' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('display' as const), slot: fc.nat(6), pick: fc.nat(12) }),
  fc.record({ kind: fc.constant('rule' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('card' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('rowKey' as const) }),
  fc.record({ kind: fc.constant('undo' as const) }),
  fc.record({ kind: fc.constant('redo' as const) }),
)

describe('grid designer output', () => {
  it('passes validateDefinition after every successful edit and round-trips export', () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 12 }), (ops) => {
        let history: History<GridDesignerDoc> = { past: [], present: seeded(), future: [] }
        const apply = (result: GridEdit) => {
          if (!result.ok) return
          history = commitHistory(history, result.doc, (left, right) => JSON.stringify(left) === JSON.stringify(right))
          const defined = validateDefinition(result.doc, definedOptions)
          expect(defined.errors, JSON.stringify(defined.errors)).toEqual([])
        }
        for (const op of ops) {
          const doc = history.present
          const columns = columnList(doc)
          const column = columns[op.kind === 'place' || op.kind === 'rowKey' ? 0 : 'slot' in op ? op.slot % Math.max(columns.length, 1) : 0]
          if (op.kind === 'undo') {
            history = undoHistory(history)
            expect(validateDefinition(history.present, definedOptions).errors).toEqual([])
            continue
          }
          if (op.kind === 'redo') {
            history = redoHistory(history)
            expect(validateDefinition(history.present, definedOptions).errors).toEqual([])
            continue
          }
          if (op.kind === 'place') {
            apply(placeColumn(doc, pointers[op.slot % pointers.length] ?? '/title', virtuals))
            continue
          }
          if (op.kind === 'rowKey') {
            apply(setRowKey(doc, '/title'))
            continue
          }
          if (!column) continue
          if (op.kind === 'remove') apply(removeColumn(doc, column.id))
          if (op.kind === 'shift') apply(shiftColumn(doc, column.id, op.direction))
          if (op.kind === 'reorder') {
            const over = columns[op.to % columns.length]
            if (over) apply(reorderColumns(doc, column.id, over.id))
          }
          if (op.kind === 'label') apply(setColumnLabel(doc, column.id, 'Renamed'))
          if (op.kind === 'width') apply(setColumnWidth(doc, column.id, op.width))
          if (op.kind === 'pin') apply(setColumnPin(doc, column.id, 'left'))
          if (op.kind === 'flag') apply(setColumnFlag(doc, column.id, 'filterable', true))
          if (op.kind === 'display' && column.pointer !== '$select') {
            const schema = column.pointer.startsWith('/') ? schemaAt(doc.dataSchema, column.pointer) : { type: 'string' }
            const choices = offeredDisplays(schema, [])
            const display = choices[op.pick % Math.max(choices.length, 1)]
            if (display) apply(setColumnDisplay(doc, column.id, display, [], column.pointer.startsWith('$') ? 'string' : undefined))
          }
          if (op.kind === 'rule' && (column.display === 'tag' || column.display === 'badge')) {
            apply(addTagRule(doc, column.id, { match: 'Alpha', tone: 'teal' }))
          }
          if (op.kind === 'card') apply(setCard(doc, { title: column.id, fields: [] }))
        }
        const doc = history.present
        expect(validateDefinition(doc, definedOptions).errors).toEqual([])
        const exported = exportGridJson(doc)
        const imported = importGrid(blankGrid(), exported, definedOptions)
        expect(imported.applied, imported.errors.map((error) => error.message).join('; ')).toBe(true)
        if (imported.applied) expect(exportGridJson(imported.doc)).toBe(exportGridJson(normalizeGrid(doc)))
      }),
      { numRuns: 20 },
    )
  })
})

function seeded(): GridDesignerDoc {
  const doc = blankGrid()
  const properties = doc.dataSchema.properties as Record<string, unknown>
  properties.title = { type: 'string', title: 'Title', enum: ['Alpha', 'Beta'] }
  properties.qty = { type: 'number', title: 'Qty' }
  properties.when = { type: 'string', format: 'date', title: 'When' }
  properties.lines = { type: 'array', title: 'Lines', items: { type: 'string' } }
  properties.supplier = { type: 'string', title: 'Supplier', 'x-loomtiq': { lookup: { source: 'dataset:1', valueColumn: 'id' } } }
  properties.flag = { type: 'boolean', title: 'Flag' }
  properties.score = { type: 'number', title: 'Score', minimum: 0, maximum: 1 }
  return doc
}

function columnList(doc: GridDesignerDoc): { id: string; pointer: string; display?: string }[] {
  const columns = doc.gridLayout.columns
  if (!Array.isArray(columns)) return []
  return columns.filter((column): column is { id: string; pointer: string; display?: string } => {
    return typeof column === 'object' && column !== null && 'id' in column && 'pointer' in column
  })
}
