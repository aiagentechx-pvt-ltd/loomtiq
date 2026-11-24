import fc from 'fast-check'
import { validateDefinition } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import {
  addField,
  addSection,
  blankDocument,
  commitHistory,
  moveField,
  redoHistory,
  removeField,
  setKeyword,
  setReadOnly,
  setSectionColumns,
  setSpan,
  setUiText,
  setVisibleWhen,
  undoHistory,
  type DesignerDoc,
  type EditResult,
  type History,
} from '../../designer/src/index.ts'
import { sectionsOf } from '../../designer/src/view.ts'
import { exportDefinitionJson, importDefinition, normalizeDocument } from '../../designer/src/io.ts'
import { rjsfMarkup } from '../src/render.js'

type Op =
  | { kind: 'add'; type: 'text' | 'number' | 'email' | 'select' | 'lookup'; name: string }
  | { kind: 'remove'; slot: number }
  | { kind: 'move'; slot: number; section: number }
  | { kind: 'constraint'; slot: number }
  | { kind: 'readOnly'; slot: number }
  | { kind: 'widget'; slot: number }
  | { kind: 'span'; slot: number }
  | { kind: 'visibleWhen'; slot: number }
  | { kind: 'section' }
  | { kind: 'columns'; section: number; columns: 1 | 2 | 3 }
  | { kind: 'undo' }
  | { kind: 'redo' }

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant('add' as const),
    type: fc.constantFrom('text' as const, 'number' as const, 'email' as const, 'select' as const, 'lookup' as const),
    name: fc.stringMatching(/^[a-z][a-z0-9]{0,5}$/),
  }),
  fc.record({ kind: fc.constant('remove' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('move' as const), slot: fc.nat(6), section: fc.nat(3) }),
  fc.record({ kind: fc.constant('constraint' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('readOnly' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('widget' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('span' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('visibleWhen' as const), slot: fc.nat(6) }),
  fc.record({ kind: fc.constant('section' as const) }),
  fc.record({ kind: fc.constant('columns' as const), section: fc.nat(3), columns: fc.constantFrom(1 as const, 2 as const, 3 as const) }),
  fc.record({ kind: fc.constant('undo' as const) }),
  fc.record({ kind: fc.constant('redo' as const) }),
)

describe('designer output', () => {
  it('passes validateDefinition and renders in real rjsf for random edit sequences', () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 10 }), (ops) => {
        let history: History<DesignerDoc> = { past: [], present: blankDocument(), future: [] }
        const used = new Set<string>()
        const apply = (result: EditResult) => {
          if (!result.ok) return
          history = commitHistory(history, result.doc, (left, right) => JSON.stringify(left) === JSON.stringify(right))
          const defined = validateDefinition(result.doc, { designer: true })
          expect(defined.errors, JSON.stringify(defined.errors)).toEqual([])
        }
        for (const op of ops) {
          const doc = history.present
          const fields = fieldNames(doc)
          if (op.kind === 'add') {
            if (used.has(op.name)) continue
            used.add(op.name)
            apply(addField(doc, inputFor(op.type, op.name)))
            continue
          }
          if (op.kind === 'undo') {
            history = undoHistory(history)
            continue
          }
          if (op.kind === 'redo') {
            history = redoHistory(history)
            continue
          }
          if (op.kind === 'section') {
            apply(addSection(doc, `Section ${sectionsOf(doc).length + 1}`))
            continue
          }
          if (op.kind === 'columns') {
            const sections = sectionsOf(doc)
            const section = sections[op.section % sections.length]
            if (section) apply(setSectionColumns(doc, section.id, op.columns))
            continue
          }
          const name = fields[op.slot % Math.max(fields.length, 1)]
          if (!name) continue
          const pointer = `/${name}`
          if (op.kind === 'remove') apply(removeField(doc, pointer))
          if (op.kind === 'move') {
            const sections = sectionsOf(doc)
            const section = sections[op.section % sections.length]
            if (section) apply(moveField(doc, pointer, section.id, 0))
          }
          if (op.kind === 'constraint') apply(constrain(doc, pointer))
          if (op.kind === 'readOnly') apply(setReadOnly(doc, pointer, true))
          if (op.kind === 'widget') apply(setWidget(doc, pointer))
          if (op.kind === 'span') apply(setSpan(doc, pointer, 2))
          if (op.kind === 'visibleWhen') {
            const other = fields.find((item) => item !== name)
            if (other) apply(setVisibleWhen(doc, pointer, { pointer: `/${other}`, op: 'filled' }))
          }
        }
        const doc = history.present
        const defined = validateDefinition(doc, { designer: true })
        expect(defined.errors, JSON.stringify(defined.errors)).toEqual([])
        const html = rjsfMarkup(doc.dataSchema, doc.uiSchema, {})
        expect(html).toContain('<form')
        const exported = exportDefinitionJson(doc)
        const imported = importDefinition(blankDocument(), exported)
        expect(imported.applied, imported.errors.map((error) => error.message).join('; ')).toBe(true)
        if (imported.applied) expect(exportDefinitionJson(imported.doc)).toBe(exportDefinitionJson(normalizeDocument(doc)))
      }),
      { numRuns: 20 },
    )
  })
})

function fieldNames(doc: DesignerDoc): string[] {
  const properties = doc.dataSchema.properties
  if (!properties || typeof properties !== 'object') return []
  return Object.keys(properties as Record<string, unknown>)
}

function inputFor(type: 'text' | 'number' | 'email' | 'select' | 'lookup', name: string) {
  if (type === 'select') return { type: 'select' as const, name, title: name, enumValues: ['north', 'south'] }
  if (type === 'lookup') {
    return { type: 'lookup' as const, name, title: name, lookup: { source: 'dataset:1', valueColumn: 'id', labelColumn: 'name' } }
  }
  return { type, name, title: name }
}

function constrain(doc: DesignerDoc, pointer: string): EditResult {
  const name = pointer.slice(1)
  const properties = doc.dataSchema.properties as Record<string, { type?: string }>
  const type = properties[name]?.type
  if (type === 'number' || type === 'integer') return setKeyword(doc, pointer, 'minimum', 0)
  if (type === 'string') return setKeyword(doc, pointer, 'minLength', 1)
  return { ok: false, message: 'no constraint' }
}

function setWidget(doc: DesignerDoc, pointer: string): EditResult {
  const name = pointer.slice(1)
  const properties = doc.dataSchema.properties as Record<string, { type?: string }>
  if (properties[name]?.type !== 'string') return { ok: false, message: 'not text' }
  return setUiText(doc, pointer, 'ui:widget', 'textarea')
}
