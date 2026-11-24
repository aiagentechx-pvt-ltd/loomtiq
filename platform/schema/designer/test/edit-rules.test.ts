import { decimalPattern, validateDefinition } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, commitHistory, redoHistory, undoHistory } from '../src/history.js'
import {
  addField,
  addSection,
  blankDocument,
  moveField,
  moveSection,
  placeSection,
  removeField,
  setDisplay,
  setEnum,
  setKeyword,
  setLookupSettings,
  setMessage,
  setOption,
  setReadOnly,
  setRequired,
  setRequiredWhenVisible,
  setSchemaWidget,
  setSectionColumns,
  setSpan,
  setSteps,
  setUiText,
  setVisibleWhen,
  type AddFieldInput,
  type EditResult,
} from '../src/mutate.js'
import { sampleRecord } from '../src/sample.js'
import { fieldNameOf } from '../src/tree.js'
import type { DesignerDoc } from '../src/types.js'
import { fieldsOf, propertySchema, purposeOf, rjsfWidgetChoices, sectionsOf } from '../src/view.js'

function unwrap(result: EditResult): DesignerDoc {
  if (!result.ok) throw new Error(result.message)
  return result.doc
}

function rejected(result: EditResult): string {
  if (result.ok) throw new Error('The edit was accepted')
  return result.message
}

function build(...inputs: AddFieldInput[]): DesignerDoc {
  return inputs.reduce((doc, input) => unwrap(addField(doc, input)), blankDocument())
}

/** A small batch record: a text field, numbers, a flag, line items, and a lookup. */
function batchDoc(): DesignerDoc {
  return build(
    { type: 'text', name: 'line', title: 'Line' },
    { type: 'number', name: 'weight', title: 'Weight' },
    { type: 'integer', name: 'pieces', title: 'Pieces' },
    { type: 'boolean', name: 'inspected', title: 'Inspected' },
    { type: 'lines', name: 'yarn', title: 'Yarn', lineColumn: 'sku' },
    { type: 'lookup', name: 'grade', title: 'Grade', lookup: { source: 'dataset:grades', valueColumn: 'code', labelColumn: 'name' } },
  )
}

function sectionIds(doc: DesignerDoc): string[] {
  return sectionsOf(doc).map((section) => section.id)
}

describe('adding fields', () => {
  it('writes each built-in type in the form the renderer and the server read', () => {
    const doc = build(
      { type: 'longText', name: 'notes', title: '  Notes  ' },
      { type: 'date', name: 'cut' },
      { type: 'dateTime', name: 'weighed' },
      { type: 'email', name: 'contact' },
      { type: 'url', name: 'site' },
      { type: 'select', name: 'line', enumValues: ['North', 'South'], enumLabels: ['North line', 'South line'] },
      { type: 'money', name: 'price', currency: 'JPY' },
      { type: 'decimal', name: 'qty', scale: 3 },
      { type: 'text', name: 'code', pattern: '^[A-Z]+$', format: 'email', widget: 'textarea', schemaWidget: 'money' },
    )
    const properties = doc.dataSchema.properties as Record<string, Record<string, unknown>>
    expect(properties.notes).toEqual({ type: 'string', title: 'Notes' })
    expect(doc.uiSchema.notes).toEqual({ 'ui:widget': 'textarea' })
    expect(properties.cut).toEqual({ type: 'string', format: 'date' })
    expect(properties.weighed).toEqual({ type: 'string', format: 'date-time' })
    expect(properties.contact).toEqual({ type: 'string', format: 'email' })
    expect(properties.site).toEqual({ type: 'string', format: 'uri', pattern: '^https?://' })
    expect(properties.line).toEqual({ type: 'string', enum: ['North', 'South'] })
    expect(doc.uiSchema.line).toEqual({ 'ui:widget': 'select', 'ui:enumNames': ['North line', 'South line'] })
    expect(properties.price).toEqual({ type: 'string', pattern: decimalPattern(0), 'x-loomtiq': { type: 'money', currency: 'JPY', scale: 0 } })
    expect(doc.uiSchema.price).toEqual({ 'ui:loomtiq': { widget: 'money' } })
    expect(properties.qty).toEqual({ type: 'string', pattern: decimalPattern(3), 'x-loomtiq': { type: 'decimal', scale: 3 } })
    expect(properties.code).toEqual({ type: 'string', pattern: '^[A-Z]+$', format: 'email' })
    expect(doc.uiSchema.code).toEqual({ 'ui:widget': 'textarea', 'ui:loomtiq': { widget: 'money' } })
    expect(doc.uiSchema['ui:order']).toEqual(['notes', 'cut', 'weighed', 'contact', 'site', 'line', 'price', 'qty', 'code'])
  })

  it('rejects each invalid field with a message and leaves the document alone', () => {
    const doc = batchDoc()
    const before = JSON.stringify(doc)
    const cases: [AddFieldInput, string, { namePattern?: RegExp }?][] = [
      [{ type: 'text', name: 'constructor' }, 'Property name "constructor" is not allowed'],
      [{ type: 'text', name: '$age' }, 'Property name "$age" is reserved'],
      [{ type: 'text', name: '9lives' }, 'Property name "9lives" must start with a letter or underscore and use only letters, digits, and underscores'],
      [{ type: 'text', name: 'Line2' }, 'Property name "Line2" does not match the host pattern', { namePattern: /^[a-z0-9]+$/ }],
      [{ type: 'text', name: 'line' }, 'A field named "line" already exists'],
      [{ type: 'text', name: 'bay', title: 'x'.repeat(81) }, 'Title is longer than 80 characters'],
      [{ type: 'select', name: 'bay' }, 'Select needs at least one allowed value'],
      [{ type: 'select', name: 'bay', enumValues: ['A', 'A'] }, 'Allowed values must be unique and not empty'],
      [{ type: 'select', name: 'bay', enumValues: ['A', ''] }, 'Allowed values must be unique and not empty'],
      [{ type: 'money', name: 'bay', currency: 'QQQ' }, 'Money needs a currency code from the currency table'],
      [{ type: 'decimal', name: 'bay' }, 'A decimal field needs a scale from 0 to 12'],
      [{ type: 'decimal', name: 'bay', scale: 13 }, 'A decimal field needs a scale from 0 to 12'],
      [{ type: 'decimal', name: 'bay', scale: 1.5 }, 'A decimal field needs a scale from 0 to 12'],
      [{ type: 'lookup', name: 'bay', lookup: { source: 'dataset:lines', valueColumn: 'code', labelColumn: '' } }, 'Lookup needs a source, a value column, and a label column'],
      [{ type: 'lookup', name: 'bay' }, 'Lookup needs a source, a value column, and a label column'],
      [{ type: 'lines', name: 'bay' }, 'Line items need a column name'],
      [{ type: 'lines', name: 'bay', lineColumn: 'bad name' }, 'Property name "bad name" must start with a letter or underscore and use only letters, digits, and underscores'],
      [{ type: 'text', name: 'bay', pattern: 'a'.repeat(301) }, 'Pattern is longer than 300 characters'],
      [{ type: 'text', name: 'bay', format: 'batch-tag' }, 'Format "batch-tag" is not registered'],
      [{ type: 'colour' as AddFieldInput['type'], name: 'bay' }, 'This field type is not available'],
    ]
    for (const [input, message, options] of cases) {
      expect(rejected(addField(doc, input, options))).toBe(message)
    }
    expect(JSON.stringify(doc)).toBe(before)
    expect(addField(doc, { type: 'text', name: 'bay', format: 'batch-tag' }, { formats: ['batch-tag'] }).ok).toBe(true)
  })

  it('places a field in the named section and repairs a document without sections or properties', () => {
    const twoSections = unwrap(addSection(blankDocument(), 'Quality'))
    const placed = unwrap(addField(twoSections, { type: 'text', name: 'contact', sectionId: 's_2' }))
    expect(sectionsOf(placed).map((section) => section.fields)).toEqual([[], ['/contact']])

    const bare: DesignerDoc = { dataSchema: { type: 'object' }, uiSchema: {} }
    const repaired = unwrap(addField(bare, { type: 'text', name: 'line' }))
    expect(repaired.dataSchema.properties).toEqual({ line: { type: 'string' } })
    expect(sectionsOf(repaired)).toEqual([{ id: 's_main', title: 'Main', columns: 1, fields: ['/line'] }])

    const noSections: DesignerDoc = { dataSchema: { type: 'object', properties: {} }, uiSchema: { 'ui:loomtiq': { version: 1, sections: 'none' } } }
    expect(sectionIds(unwrap(addSection(noSections, 'Quality')))).toEqual(['s_main', 's_2'])

    const emptyList: DesignerDoc = { dataSchema: { type: 'object', properties: {} }, uiSchema: { 'ui:loomtiq': { version: 1, sections: [] } } }
    const unplaced = unwrap(addField(emptyList, { type: 'text', name: 'line' }))
    expect(fieldsOf(unplaced)).toEqual([{ name: 'line', pointer: '/line', title: 'line', placed: false, kind: 'string' }])
  })
})

describe('removing fields', () => {
  it('drops the field from required, sections, rules, and conditions that name it', () => {
    let doc = batchDoc()
    doc = unwrap(setRequired(doc, '/line', true))
    doc = unwrap(setRequired(doc, '/pieces', true))
    doc = unwrap(setRequired(doc, '/weight', true))
    doc = unwrap(setVisibleWhen(doc, '/pieces', { pointer: '/line', op: 'filled' }))
    doc = unwrap(setVisibleWhen(doc, '/weight', { pointer: '/line', op: 'eq', value: 'North' }))
    doc = unwrap(setRequiredWhenVisible(doc, '/weight', true))
    const removed = unwrap(removeField(doc, '/line'))
    expect(removed.dataSchema.required).toEqual(['pieces'])
    expect(propertySchema(removed, '/line')).toBeUndefined()
    expect(removed.uiSchema.pieces).toEqual({ 'ui:loomtiq': {} })
    expect(sectionsOf(removed)[0]?.fields).not.toContain('/line')
    expect(removed.dataSchema.allOf).toEqual([{ if: { properties: { line: { const: 'North' } }, required: ['line'] }, then: { required: ['weight'] } }])

    const last = unwrap(removeField(unwrap(removeField(removed, '/weight')), '/pieces'))
    expect(last.dataSchema.required).toBeUndefined()
    expect(last.dataSchema.allOf).toBeUndefined()
    expect(rejected(removeField(doc, '/bay'))).toBe('This field is not in the Data Schema')
    expect(rejected(removeField(doc, '/yarn/sku'))).toBe('This field is not in the Data Schema')
  })
})

describe('sections', () => {
  it('adds, moves, places, and sizes sections and refuses moves that go nowhere', () => {
    const doc = blankDocument()
    expect(rejected(addSection(doc, '   '))).toBe('Section title is empty')
    expect(rejected(addSection(doc, 'x'.repeat(81)))).toBe('Section title is longer than 80 characters')
    const three = unwrap(addSection(unwrap(addSection(doc, 'Quality')), 'Yarn'))
    expect(sectionsOf(three).map((section) => section.title)).toEqual(['Main', 'Quality', 'Yarn'])
    const gap = unwrap(placeSection(three, 's_2', 2))
    expect(sectionIds(unwrap(addSection(unwrap(moveSection(gap, 's_main', 1)), 'Water')))).toEqual(['s_3', 's_main', 's_2', 's_4'])
    expect(rejected(moveSection(three, 's_main', -1))).toBe('That section cannot move further')
    expect(rejected(moveSection(three, 's_9', 1))).toBe('That section cannot move further')
    expect(rejected(placeSection(three, 's_9', 0))).toBe('This section is not in the form')
    expect(rejected(placeSection(three, 's_3', 9))).toBe('That section cannot move further')
    expect(sectionIds(unwrap(placeSection(three, 's_3', -4)))).toEqual(['s_3', 's_main', 's_2'])
    expect(rejected(setSectionColumns(three, 's_9', 2))).toBe('This section is not in the form')
    expect(sectionsOf(unwrap(setSectionColumns(three, 's_2', 3)))[1]?.columns).toBe(3)
  })

  it('moves a field to a clamped index and refuses an unknown field or section', () => {
    const doc = batchDoc()
    const moved = unwrap(moveField(doc, '/grade', 's_main', -3))
    expect(sectionsOf(moved)[0]?.fields[0]).toBe('/grade')
    expect(moved.uiSchema['ui:order']).toEqual(['grade', 'line', 'weight', 'pieces', 'inspected', 'yarn'])
    expect(rejected(moveField(doc, '/bay', 's_main', 0))).toBe('This field is not in the Data Schema')
    expect(rejected(moveField(doc, '/line', 's_9', 0))).toBe('This section is not in the form')
    const odd: DesignerDoc = { ...doc, uiSchema: { ...doc.uiSchema, 'ui:loomtiq': { version: 1, sections: [{ id: 's_main', fields: ['/line', 7] }, 'junk'] } } }
    const kept = unwrap(moveField(odd, '/line', 's_main', 1))
    expect(kept.uiSchema['ui:order']).toEqual(['line'])
  })

  it('names a new section after the ids already used and tolerates loose section lists', () => {
    const skipped: DesignerDoc = { dataSchema: { type: 'object', properties: {} }, uiSchema: { 'ui:loomtiq': { version: 1, sections: [{ id: 's_2', fields: [] }] } } }
    expect(sectionIds(unwrap(addSection(skipped, 'Quality')))).toEqual(['s_2', 's_3'])
    const loose: DesignerDoc = {
      dataSchema: { type: 'object', properties: { line: { type: 'string' } } },
      uiSchema: { 'ui:loomtiq': { version: 1, sections: [{ id: 's_main', fields: '/line' }] } },
    }
    expect(unwrap(removeField(loose, '/line')).uiSchema['ui:order']).toEqual([])
    const bare: DesignerDoc = { dataSchema: { type: 'object', properties: { line: { type: 'string' } } }, uiSchema: {} }
    expect(unwrap(removeField(bare, '/line')).uiSchema).toEqual({ 'ui:order': [] })
  })
})

describe('data rules', () => {
  it('toggles required and read-only, and refuses a field that is not there', () => {
    const doc = batchDoc()
    const required = unwrap(setRequired(doc, '/line', true))
    expect(required.dataSchema.required).toEqual(['line'])
    expect(unwrap(setRequired(required, '/line', false)).dataSchema.required).toBeUndefined()
    expect(rejected(setRequired(doc, '/bay', true))).toBe('This field is not in the Data Schema')
    const locked = unwrap(setReadOnly(doc, '/line', true))
    expect(propertySchema(locked, '/line')?.readOnly).toBe(true)
    expect(propertySchema(unwrap(setReadOnly(locked, '/line', false)), '/line')).toEqual({ type: 'string', title: 'Line' })
    expect(rejected(setReadOnly(doc, '/bay', true))).toBe('This field is not in the Data Schema')
  })

  it('accepts only the constraints that fit the field type and value', () => {
    const doc = batchDoc()
    const cases: [string, string, unknown, string][] = [
      ['/bay', 'minLength', 1, 'This field is not in the Data Schema'],
      ['/line', 'const', 'x', 'This constraint is not editable here'],
      ['/weight', 'minLength', 1, 'This constraint does not apply to this field'],
      ['/line', 'minimum', 1, 'This constraint does not apply to this field'],
      ['/line', 'maxItems', 1, 'This constraint does not apply to this field'],
      ['/line', 'pattern', '', 'Pattern is empty'],
      ['/line', 'pattern', 'a'.repeat(301), 'Pattern is longer than 300 characters'],
      ['/line', 'format', '', 'Format is empty'],
      ['/line', 'format', 'batch-tag', 'Format "batch-tag" is not registered'],
      ['/line', 'minLength', -1, 'This constraint needs a whole number that is at least 0'],
      ['/yarn', 'maxItems', 2.5, 'This constraint needs a whole number that is at least 0'],
      ['/weight', 'maximum', Number.POSITIVE_INFINITY, 'This constraint needs a finite number'],
      ['/pieces', 'minimum', '3', 'This constraint needs a finite number'],
      ['/weight', 'multipleOf', 0, 'multipleOf must be greater than 0'],
    ]
    for (const [pointer, keyword, value, message] of cases) {
      expect(rejected(setKeyword(doc, pointer, keyword, value))).toBe(message)
    }
    const rows = unwrap(setKeyword(doc, '/yarn', 'maxItems', 20))
    expect(propertySchema(rows, '/yarn')?.maxItems).toBe(20)
    const step = unwrap(setKeyword(doc, '/weight', 'multipleOf', 0.5))
    expect(propertySchema(unwrap(setKeyword(step, '/weight', 'multipleOf', undefined)), '/weight')).toEqual({ type: 'number', title: 'Weight' })
    const nullable: DesignerDoc = { ...doc, dataSchema: { ...doc.dataSchema, properties: { tag: { type: ['null', 'string'] }, odd: { type: [null] } } } }
    expect(propertySchema(unwrap(setKeyword(nullable, '/tag', 'maxLength', 12)), '/tag')?.maxLength).toBe(12)
    expect(rejected(setKeyword(nullable, '/odd', 'maxLength', 12))).toBe('This constraint does not apply to this field')
  })

  it('writes allowed values with labels and removes them when the list is cleared', () => {
    const doc = batchDoc()
    expect(rejected(setEnum(doc, '/bay', ['A']))).toBe('This field is not in the Data Schema')
    expect(rejected(setEnum(doc, '/weight', ['1']))).toBe('Allowed values apply to text fields')
    expect(rejected(setEnum(doc, '/line', ['North', '']))).toBe('An allowed value is empty')
    expect(rejected(setEnum(doc, '/line', ['North', 'North']))).toBe('Allowed values must be unique')
    expect(rejected(setEnum(doc, '/line', ['North', 'South'], ['North line']))).toBe('Each allowed value needs one label')
    const labelled = unwrap(setEnum(doc, '/line', ['North', 'South'], ['North line', 'South line']))
    expect(propertySchema(labelled, '/line')?.enum).toEqual(['North', 'South'])
    expect(labelled.uiSchema.line).toEqual({ 'ui:enumNames': ['North line', 'South line'], 'ui:widget': 'select' })
    const plain = unwrap(setEnum(labelled, '/line', ['North']))
    expect(plain.uiSchema.line).toEqual({ 'ui:widget': 'select' })
    const cleared = unwrap(setEnum(labelled, '/line', []))
    expect(propertySchema(cleared, '/line')?.enum).toBeUndefined()
    expect(cleared.uiSchema.line).toEqual({ 'ui:widget': 'select' })
  })

  it('writes and clears a validation message for one keyword', () => {
    const doc = batchDoc()
    expect(rejected(setMessage(doc, '/bay', 'minimum', 'Too low'))).toBe('This field is not in the Data Schema')
    expect(rejected(setMessage(doc, '/weight', 'minimum', 'x'.repeat(201)))).toBe('A message is longer than 200 characters')
    expect(rejected(setMessage(doc, '/weight', '', 'Too low'))).toBe('A message needs a keyword')
    const both = unwrap(setMessage(unwrap(setMessage(doc, '/weight', 'minimum', 'Too light')), '/weight', 'maximum', 'Too heavy'))
    expect(propertySchema(both, '/weight')?.['x-loomtiq']).toEqual({ messages: { minimum: 'Too light', maximum: 'Too heavy' } })
    const one = unwrap(setMessage(both, '/weight', 'maximum', ''))
    expect(propertySchema(one, '/weight')?.['x-loomtiq']).toEqual({ messages: { minimum: 'Too light' } })
    expect(propertySchema(unwrap(setMessage(one, '/weight', 'minimum', undefined)), '/weight')).toEqual({ type: 'number', title: 'Weight' })
    const grade = unwrap(setMessage(doc, '/grade', 'minLength', ''))
    expect(propertySchema(grade, '/grade')?.['x-loomtiq']).toEqual({ lookup: { source: 'dataset:grades', valueColumn: 'code' } })
  })
})

describe('layout settings', () => {
  it('limits label, help, placeholder, and widget text, and clears a value', () => {
    const doc = batchDoc()
    expect(rejected(setUiText(doc, '/line', 'ui:title', 'x'.repeat(81)))).toBe('This text is too long')
    expect(rejected(setUiText(doc, '/line', 'ui:help', 'x'.repeat(501)))).toBe('This text is too long')
    expect(rejected(setUiText(doc, '/line', 'ui:placeholder', 'x'.repeat(121)))).toBe('This text is too long')
    expect(rejected(setUiText(doc, '/line', 'ui:widget', 'x'.repeat(81)))).toBe('This text is too long')
    expect(rejected(setUiText(doc, '/bay', 'ui:title', 'Bay'))).toBe('This field is not in the Data Schema')
    expect(rejected(setUiText(doc, '/inspected', 'ui:widget', 'textarea'))).toBe('Widget "textarea" does not apply to this field')
    const help = unwrap(setUiText(doc, '/line', 'ui:help', 'Where the batch is made'))
    expect(help.uiSchema.line).toEqual({ 'ui:help': 'Where the batch is made' })
    expect(unwrap(setUiText(help, '/line', 'ui:help', '')).uiSchema.line).toEqual({})
    const rjsf = unwrap(setUiText(doc, '/grade', 'ui:widget', 'text'))
    expect(rjsf.uiSchema.grade).toMatchObject({ 'ui:widget': 'text' })
    expect((rjsf.uiSchema.grade as Record<string, Record<string, unknown>>)['ui:loomtiq']?.widget).toBeUndefined()
  })

  it('sets a schema widget only when it fits and the lookup is complete', () => {
    const doc = batchDoc()
    expect(rejected(setSchemaWidget(doc, '/bay', 'money'))).toBe('This field is not in the Data Schema')
    expect(rejected(setSchemaWidget(doc, '/inspected', 'money'))).toBe('Widget "money" does not apply to this field')
    const half: DesignerDoc = { ...doc, uiSchema: { ...doc.uiSchema, grade: {} } }
    expect(rejected(setSchemaWidget(half, '/grade', 'dataset-lookup'))).toBe('Lookup settings are incomplete')
    const looked = unwrap(setSchemaWidget(doc, '/grade', 'dataset-lookup'))
    expect(looked.uiSchema.grade).toMatchObject({ 'ui:loomtiq': { widget: 'dataset-lookup', labelColumn: 'name' } })
    expect(unwrap(setSchemaWidget(looked, '/line', undefined)).uiSchema.line).toEqual({})
    const priced = build({ type: 'money', name: 'price', currency: 'USD' })
    const unset = unwrap(setSchemaWidget(unwrap(setUiText(priced, '/price', 'ui:title', 'Price')), '/price', undefined))
    expect(unset.uiSchema.price).toEqual({ 'ui:title': 'Price' })
    expect(unwrap(setSchemaWidget(priced, '/price', undefined)).uiSchema.price).toEqual({})
  })

  it('writes the server lookup and the widget lookup together', () => {
    const doc = batchDoc()
    const ok = { source: 'dataset:grades', valueColumn: 'code', labelColumn: 'name' }
    const cases: [string, Parameters<typeof setLookupSettings>[2], string][] = [
      ['/bay', ok, 'This field is not in the Data Schema'],
      ['/inspected', ok, 'Lookup applies to text or number fields'],
      ['/line', { ...ok, source: '  ' }, 'Lookup needs a data source'],
      ['/line', { ...ok, source: 'd'.repeat(121) }, 'Lookup needs a data source'],
      ['/line', { ...ok, valueColumn: '' }, 'Lookup needs a value column'],
      ['/line', { ...ok, labelColumn: ' ' }, 'Lookup needs a label column'],
      ['/line', { ...ok, extraColumns: ['a', 'b', 'c', 'd', 'e'] }, 'Extra dropdown columns are limited to 4'],
      ['/line', { ...ok, extraColumns: ['a', ' a '] }, 'Extra dropdown columns must be unique'],
      ['/line', { ...ok, filter: { column: '', fromPointer: '/weight' } }, 'A lookup filter needs a column and a field'],
      ['/line', { ...ok, filter: { column: 'line', fromPointer: 'weight' } }, 'A lookup filter needs a column and a field'],
      ['/line', { ...ok, filter: { column: 'line', fromPointer: '/bay' } }, 'This pointer must be a sibling or ancestor-level field'],
      ['/line', { ...ok, filter: { column: 'line', fromPointer: '/yarn/sku' } }, 'This pointer must be a sibling or ancestor-level field'],
      ['/line', { ...ok, filter: { column: 'line', fromPointer: '/__proto__' } }, 'This pointer must be a sibling or ancestor-level field'],
    ]
    for (const [pointer, settings, message] of cases) {
      expect(rejected(setLookupSettings(doc, pointer, settings))).toBe(message)
    }
    const full = unwrap(
      setLookupSettings(doc, '/line', {
        ...ok,
        extraColumns: ['origin', ' '],
        pageSize: 25,
        filter: { column: 'cell', fromPointer: '/pieces' },
        allowFreeText: true,
      }),
    )
    expect(propertySchema(full, '/line')?.['x-loomtiq']).toEqual({
      lookup: { source: 'dataset:grades', valueColumn: 'code', filter: { column: 'cell', fromPointer: '/pieces' }, allowFreeText: true },
    })
    expect(full.uiSchema.line).toEqual({
      'ui:loomtiq': {
        widget: 'dataset-lookup',
        source: 'dataset:grades',
        valueColumn: 'code',
        labelColumn: 'name',
        extraColumns: ['origin'],
        pageSize: 25,
        filter: { column: 'cell', fromPointer: '/pieces' },
        allowFreeText: true,
      },
    })
    const withWidget: DesignerDoc = { ...full, uiSchema: { ...full.uiSchema, line: { ...(full.uiSchema.line as object), 'ui:widget': 'dataset-lookup' } } }
    const plain = unwrap(setLookupSettings(withWidget, '/line', { ...ok, pageSize: 10 }))
    expect(plain.uiSchema.line).toEqual({ 'ui:loomtiq': { widget: 'dataset-lookup', source: 'dataset:grades', valueColumn: 'code', labelColumn: 'name' } })
    expect(validateDefinition(plain, { designer: true }).errors).toEqual([])
  })

  it('sets display, span, and options, and refuses unknown fields and option names', () => {
    const doc = batchDoc()
    expect(rejected(setDisplay(doc, '/bay', 'text'))).toBe('This field is not in the Data Schema')
    expect(rejected(setDisplay(doc, '/inspected', 'currency'))).toBe('Display "currency" does not apply to this field')
    expect(rejected(setSpan(doc, '/bay', 2))).toBe('This field is not in the Data Schema')
    expect(unwrap(setSpan(unwrap(setSpan(doc, '/line', 2)), '/line', undefined)).uiSchema.line).toEqual({})
    expect(rejected(setOption(doc, '/bay', 'rows', 3))).toBe('This field is not in the Data Schema')
    expect(rejected(setOption(doc, '/line', 'ui:rows', 3))).toBe('This option name is not editable')
    const rows = unwrap(setOption(doc, '/line', 'rows', 3))
    expect(rows.uiSchema.line).toEqual({ 'ui:options': { rows: 3 } })
    expect(unwrap(setOption(rows, '/line', 'rows', '')).uiSchema.line).toEqual({})
    expect(unwrap(setSteps(unwrap(setSteps(doc, true)), false)).uiSchema['ui:loomtiq']).not.toHaveProperty('steps')
  })

  it('writes visible-when and required-when-visible as a Data Schema rule', () => {
    const doc = batchDoc()
    expect(rejected(setVisibleWhen(doc, '/bay', undefined))).toBe('This field is not in the Data Schema')
    expect(rejected(setVisibleWhen(doc, '/weight', { pointer: '/bay', op: 'filled' }))).toBe('This pointer is not in the Data Schema')
    expect(rejected(setVisibleWhen(doc, '/weight', { pointer: '/line', op: 'eq' }))).toBe('This condition needs a value')
    expect(rejected(setVisibleWhen(doc, '/weight', { pointer: '/line', op: 'in', value: 'North' }))).toBe('This condition needs a list of values')
    expect(rejected(setRequiredWhenVisible(doc, '/bay', true))).toBe('This field is not in the Data Schema')
    expect(rejected(setRequiredWhenVisible(doc, '/weight', true))).toBe('Set visible when before requiring it')

    const listed = unwrap(setVisibleWhen(doc, '/weight', { pointer: '/line', op: 'in', value: ['North', 'South'] }))
    const rule = unwrap(setRequiredWhenVisible(listed, '/weight', true))
    expect(rule.dataSchema.allOf).toEqual([{ if: { properties: { line: { enum: ['North', 'South'] } }, required: ['line'] }, then: { required: ['weight'] } }])
    const filled = unwrap(setRequiredWhenVisible(unwrap(setVisibleWhen(rule, '/pieces', { pointer: '/line', op: 'filled' })), '/pieces', true))
    expect(filled.dataSchema.allOf).toHaveLength(2)
    expect((filled.dataSchema.allOf as unknown[])[1]).toEqual({ if: { properties: { line: { minLength: 1 } }, required: ['line'] }, then: { required: ['pieces'] } })
    const off = unwrap(setRequiredWhenVisible(filled, '/weight', false))
    expect(off.dataSchema.allOf).toHaveLength(1)

    const notEqual = unwrap(setVisibleWhen(doc, '/weight', { pointer: '/line', op: 'ne', value: 'North' }))
    expect(notEqual.uiSchema.weight).toEqual({ 'ui:loomtiq': { visibleWhen: { pointer: '/line', op: 'ne', value: 'North' } } })
    expect(rejected(setRequiredWhenVisible(notEqual, '/weight', true))).toBe('Required when visible supports eq, in, and filled')
    expect(unwrap(setVisibleWhen(notEqual, '/weight', undefined)).uiSchema.weight).toEqual({})
    const foreign: DesignerDoc = {
      ...doc,
      dataSchema: { ...doc.dataSchema, allOf: ['keep', { then: 'keep' }] },
      uiSchema: { ...doc.uiSchema, weight: { 'ui:loomtiq': { visibleWhen: { pointer: '/a/b', op: 'eq', value: 1 } } } },
    }
    expect(rejected(setRequiredWhenVisible(foreign, '/weight', true))).toBe('Required when visible supports eq, in, and filled')
    expect(unwrap(setRequiredWhenVisible(foreign, '/weight', false)).dataSchema.allOf).toEqual(['keep', { then: 'keep' }])
  })
})

describe('document views', () => {
  it('reads sections, fields, purpose, and pointers defensively', () => {
    const doc: DesignerDoc = {
      dataSchema: { type: 'object', properties: { line: { type: 'string' }, odd: 'string' } },
      uiSchema: { 'ui:loomtiq': { version: 1, purpose: 'submit', sections: [{ id: 's_main', columns: 7, fields: 'none' }, { title: 'No id' }] } },
    }
    expect(sectionsOf(doc)).toEqual([{ id: 's_main', title: 's_main', columns: 1, fields: [] }])
    expect(fieldsOf(doc)).toEqual([{ name: 'line', pointer: '/line', title: 'line', placed: false, kind: 'string' }])
    expect(purposeOf(doc)).toBe('submit')
    expect(propertySchema(doc, 'line')).toEqual({ type: 'string' })
    expect(propertySchema({ dataSchema: {}, uiSchema: {} }, '/line')).toBeUndefined()
    expect(fieldsOf({ dataSchema: {}, uiSchema: {} })).toEqual([])
    expect(fieldNameOf('/a~1b~0c')).toBe('a/b~c')
    expect(fieldNameOf('/')).toBeUndefined()
    expect(rjsfWidgetChoices({ type: 'integer' })).toContain('updown')
    expect(rjsfWidgetChoices({ type: 'boolean' })).toContain('checkbox')
    expect(rjsfWidgetChoices({ type: 'array', items: { type: 'string', enum: ['a'] }, uniqueItems: true })).toContain('checkboxes')
    expect(rjsfWidgetChoices({ type: 'object' })).toEqual([])
  })

  it('previews a record from defaults, examples, enums, decimals, and types', () => {
    const record = sampleRecord({
      type: 'object',
      properties: {
        given: { type: 'string', default: 'North' },
        example: { type: 'string', examples: ['Standard'] },
        choice: { type: 'string', enum: ['A', 'B'] },
        price: { type: 'string', pattern: decimalPattern(2), 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } },
        whole: { type: 'string', pattern: decimalPattern(0), 'x-loomtiq': { type: 'decimal', scale: 0 } },
        email: { type: 'string', format: 'email' },
        site: { type: 'string', format: 'uri' },
        when: { type: 'string', format: 'date-time' },
        floor: { type: 'number', minimum: 3 },
        step: { type: 'integer', multipleOf: 5 },
        count: { type: ['integer', 'null'] },
        flag: { type: 'boolean' },
        tags: { type: 'array', items: { type: 'string' } },
        loose: { type: 'array', items: { type: 'null' } },
        nested: { type: 'object', properties: { inner: { type: 'string' } } },
        unknown: { type: 'null' },
        broken: 'string',
      },
    })
    expect(record).toEqual({
      given: 'North',
      example: 'Standard',
      choice: 'A',
      price: '0.01',
      whole: '1',
      email: 'person@example.com',
      site: 'https://example.com',
      when: '2026-01-15T00:00:00.000Z',
      floor: 3,
      step: 5,
      count: 1,
      flag: false,
      tags: ['sample'],
      loose: [],
      nested: { inner: 'sample' },
    })
    expect(sampleRecord('not a schema')).toEqual({})
  })

  it('keeps undo history bounded and ignores a commit that changes nothing', () => {
    const same = (left: number, right: number) => left === right
    let history = { past: [] as number[], present: 0, future: [] as number[] }
    expect(commitHistory(history, 0, same)).toBe(history)
    for (let value = 1; value <= HISTORY_LIMIT + 2; value += 1) history = commitHistory(history, value, same)
    expect(history.past).toHaveLength(HISTORY_LIMIT)
    expect(history.past[0]).toBe(2)
    const undone = undoHistory(history)
    expect(undone.present).toBe(HISTORY_LIMIT + 1)
    expect(redoHistory(undone).present).toBe(HISTORY_LIMIT + 2)
    expect(redoHistory(history)).toBe(history)
    expect(undoHistory({ past: [], present: 1, future: [] }).present).toBe(1)
  })
})
