import { describe, expect, it } from 'vitest'
import { checkConsistency, collectFields, isSiblingOrAncestor, placementOf, readFlag, uiAt } from '../src/index.js'
import { normalizePointer } from '../src/placement.js'

const objectSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string', title: 'Title' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sku: { type: 'string', title: 'SKU' },
          note: { type: 'string', title: 'Note' },
        },
      },
    },
  },
}

function messages(level: 'error' | 'warning', doc: unknown): string[] {
  const report = checkConsistency(doc)
  return (level === 'error' ? report.errors : report.warnings).map((item) => `${item.code} ${item.pointer} ${item.message}`)
}

describe('placement arms', () => {
  it('ignores a non-object schema and a property that is not a schema object', () => {
    expect(collectFields(null)).toEqual([])
    expect(collectFields({ type: 'object', properties: { a: true, title: { type: 'string' } } }).map((field) => field.name)).toEqual(['title'])
  })

  it('merges required, readOnly, and fixed rows from a later branch', () => {
    const fields = collectFields({
      type: 'object',
      allOf: [
        { properties: { title: { type: 'string' }, lines: { type: 'array', items: { type: 'string' } } } },
        { required: ['title'], properties: { title: { readOnly: true }, lines: { 'x-loomtiq': { fixedRows: true } } } },
      ],
    })
    expect(fields.find((field) => field.name === 'title')).toMatchObject({ required: true })
    expect(fields.find((field) => field.name === 'title')?.schema.readOnly).toBe(true)
    expect(fields.find((field) => field.name === 'lines')?.schema['x-loomtiq']).toMatchObject({ fixedRows: true })
  })

  it('skips a section that is not an object and a field id that is not a string', () => {
    const placement = placementOf(objectSchema, {
      'ui:loomtiq': { version: 1, sections: [null, { id: 's', title: 'S', columns: 1, fields: [1, '/title'] }] },
    })
    expect(placement.placed.has('/title')).toBe(true)
    expect(placement.unknown).toEqual([])
  })

  it('does not treat a string field grid as line columns, and places only listed array columns', () => {
    const stringGrid = placementOf(objectSchema, {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/title'] }] },
      title: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }] } } },
    })
    expect(stringGrid.unknown).toEqual([])

    const listed = placementOf(objectSchema, {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/lines'] }] },
      lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }] } } },
    })
    expect([...listed.placed]).toContain('/lines/*/sku')
    expect([...listed.placed]).not.toContain('/lines/*/note')

    const all = placementOf(objectSchema, {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/lines'] }] },
    })
    expect([...all.placed]).toContain('/lines/*/sku')
    expect([...all.placed]).not.toContain('/title')
  })

  it('reports an unknown grid column and drops a trailing star from ui:order', () => {
    const unknown = placementOf(objectSchema, {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/lines'] }] },
      lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'gone' }] } } },
    })
    expect(unknown.unknown.length).toBeGreaterThan(0)

    const starred = placementOf(objectSchema, {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/title', '/lines'] }] },
      'ui:order': ['title', 'lines', '*'],
    })
    expect(starred.orderMismatch).toBe(false)
  })

  it('hides a hidden widget and reads ui:options', () => {
    const placement = placementOf(
      { type: 'object', additionalProperties: false, properties: { secret: { type: 'string' } } },
      { 'ui:order': ['secret'], secret: { 'ui:widget': 'hidden' } },
    )
    expect(placement.hidden.has('/secret')).toBe(true)
    expect(readFlag({ 'ui:options': { widget: 'hidden' } }, 'widget')).toBe('hidden')
  })

  it('reads ui nodes by pointer and rejects a pointer that is not in the schema', () => {
    expect(uiAt('nope', '/title')).toBeUndefined()
    expect(uiAt({ title: { 'ui:title': 'Name' } }, '')).toMatchObject({ title: { 'ui:title': 'Name' } })
    expect(uiAt({ lines: { items: { sku: { 'ui:title': 'SKU' } } } }, '/lines/0/sku')).toMatchObject({ 'ui:title': 'SKU' })
    expect(uiAt({ title: {} }, '/gone')).toBeUndefined()
    expect(normalizePointer(objectSchema, 'title')).toBeUndefined()
    expect(normalizePointer(objectSchema, '/gone')).toBeUndefined()
    expect(normalizePointer(objectSchema, '/lines/0/sku')).toBe('/lines/*/sku')
  })

  it('rejects visibility targets that are not a sibling or an ancestor', () => {
    expect(isSiblingOrAncestor('/lines/sku', '/lines/*')).toBe(false)
    expect(isSiblingOrAncestor('/lines/sku', '/lines/0')).toBe(false)
    expect(isSiblingOrAncestor('/title', '/title')).toBe(false)
    expect(isSiblingOrAncestor('/address/city', '/title')).toBe(true)
  })
})

describe('consistency arms', () => {
  it('rejects a document without an object Data Schema', () => {
    expect(messages('error', null).join(' ')).toContain('Data Schema must be an object')
    expect(messages('error', { dataSchema: [] }).join(' ')).toContain('Data Schema must be an object')
  })

  it('rejects a section note that does not follow a field', () => {
    const doc = {
      dataSchema: objectSchema,
      uiSchema: {
        'ui:loomtiq': {
          version: 1,
          sections: [{ id: 's', title: 'S', columns: 1, fields: ['/title'], notes: [{ after: '/gone', text: 'Hi' }] }],
        },
      },
    }
    expect(messages('error', doc).join(' ')).toContain('does not follow a field')
  })

  it('does not warn that a nested field is unplaced when its parent is already unplaced', () => {
    const doc = {
      dataSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          title: { type: 'string' },
          address: { type: 'object', properties: { city: { type: 'string' } } },
        },
      },
      uiSchema: { 'ui:order': ['title'] },
    }
    const warning = messages('warning', doc).join('\n')
    expect(warning).toContain('/address')
    expect(warning).not.toContain('/address/city')
  })

  it('records tier C and tier B widgets, and an incompatible extension widget', () => {
    const file = checkConsistency({
      dataSchema: objectSchema,
      uiSchema: { title: { 'ui:widget': 'file' } },
    })
    expect(file.tier).toBe('C')
    const color = checkConsistency({
      dataSchema: objectSchema,
      uiSchema: { title: { 'ui:widget': 'color' } },
    })
    expect(color.findings.some((finding) => finding.tier === 'B')).toBe(true)
    expect(messages('error', {
      dataSchema: objectSchema,
      uiSchema: { title: { 'ui:loomtiq': { widget: 'money' } } },
    }).join(' ')).toMatch(/money|does not apply/i)
  })

  it('checks lookup filters, line displays, and missing visibility targets', () => {
    expect(messages('error', {
      dataSchema: objectSchema,
      uiSchema: { title: { 'ui:loomtiq': { filter: { column: 'c', fromPointer: '/gone' } } } },
    }).join(' ')).toContain('/gone')
    expect(messages('error', {
      dataSchema: objectSchema,
      uiSchema: { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku', display: 'date' }] } } } },
    }).join(' ')).toMatch(/date/i)
    expect(() => checkConsistency({
      dataSchema: objectSchema,
      uiSchema: { lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'gone', display: 'date' }] } } } },
    })).not.toThrow()
    expect(messages('error', {
      dataSchema: objectSchema,
      uiSchema: { title: { 'ui:loomtiq': { visibleWhen: { pointer: '/gone', op: 'filled' } } } },
    }).join(' ')).toContain('not in the Data Schema')
  })

  it('ignores tag rules on a non-enum and matches enum text without case', () => {
    const plain = messages('warning', {
      dataSchema: objectSchema,
      uiSchema: { title: { 'ui:loomtiq': { tagRules: [{ match: 'nope', tone: 'red' }] } } },
    }).join(' ')
    expect(plain).not.toContain('TAG_RULE_NO_MATCH')
    const cased = messages('warning', {
      dataSchema: { type: 'object', additionalProperties: false, properties: { status: { type: 'string', enum: ['Open'] } } },
      uiSchema: { status: { 'ui:loomtiq': { tagRules: [{ match: 'open', tone: 'green' }] } } },
    }).join(' ')
    expect(cased).not.toContain('TAG_RULE_NO_MATCH')
  })

  it('walks ui keys, markdown, templates, layout grids, and options', () => {
    expect(() => checkConsistency({ dataSchema: objectSchema, uiSchema: { title: 'Name' } })).not.toThrow()
    expect(messages('warning', {
      dataSchema: objectSchema,
      uiSchema: { 'ui:enableMarkdownInDescription': true },
    }).join(' ')).toContain('Markdown')
    expect(checkConsistency({
      dataSchema: objectSchema,
      uiSchema: { 'ui:FieldTemplate': {} },
    }).findings.some((finding) => finding.keyword === 'ui:FieldTemplate')).toBe(true)
    expect(checkConsistency({
      dataSchema: objectSchema,
      uiSchema: { 'ui:layoutGrid': { a: 1 } },
    }).findings.some((finding) => finding.keyword === 'ui:layoutGrid')).toBe(true)
    expect(messages('warning', {
      dataSchema: objectSchema,
      uiSchema: { 'ui:options': { enableMarkdownInHelp: true } },
    }).join(' ')).toContain('Markdown')
    expect(messages('warning', {
      dataSchema: objectSchema,
      uiSchema: { 'ui:loomtiq': { version: 1, extra: { 'ui:madeUp': true } } },
    }).join(' ')).not.toContain('madeUp')
  })

  it('walks x-loomtiq on properties, items, then, allOf, and definitions', () => {
    const bad = { version: 1 }
    expect(messages('error', {
      dataSchema: { type: 'object', additionalProperties: false, properties: { title: { type: 'string', 'x-loomtiq': { nope: true } } } },
    }).join(' ')).toContain('x-loomtiq')
    expect(messages('error', {
      dataSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { title: { type: 'string', 'x-loomtiq': { lookup: { source: 's', valueColumn: 'id', filter: { column: 'c', fromPointer: '/gone' } } } } },
      },
    }).join(' ')).toContain('/gone')
    expect(messages('error', {
      dataSchema: { type: 'object', properties: { lines: { type: 'array', items: { 'x-loomtiq': bad } } } },
    }).join(' ')).toContain('version')
    expect(messages('error', {
      dataSchema: { type: 'object', properties: { title: { type: 'string', then: { 'x-loomtiq': bad } } } },
    }).join(' ')).toContain('version')
    expect(messages('error', {
      dataSchema: { type: 'object', allOf: [{ 'x-loomtiq': bad }] },
    }).join(' ')).toContain('version')
    expect(messages('error', {
      dataSchema: { type: 'object', definitions: { Box: { 'x-loomtiq': bad } } },
    }).join(' ')).toContain('version')
  })

  it('warns when a nested object or array item omits additionalProperties', () => {
    const nested = messages('warning', {
      dataSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { address: { type: 'object', properties: { city: { type: 'string' } } } },
      },
    }).join(' ')
    expect(nested).toContain('/address')
    const items = messages('warning', {
      dataSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { lines: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string' } } } } },
      },
    }).join(' ')
    expect(items).toContain('/lines/*')
    expect(() => checkConsistency({
      dataSchema: { type: 'object', additionalProperties: false, properties: { title: null } },
    })).not.toThrow()
  })

  it('rejects a sort pointer and a virtual column that are not in the layout', () => {
    const base = {
      schemaVersion: 1,
      kind: 'grid',
      id: 'g',
      columns: [{ id: 'title', pointer: '/title' }],
    }
    expect(messages('error', {
      dataSchema: objectSchema,
      gridLayout: { ...base, defaultSort: [{ pointer: '/gone', dir: 'asc' }] },
    }).join(' ')).toContain('Sort does not use a column')
    expect(messages('error', {
      dataSchema: objectSchema,
      gridLayout: { ...base, columns: [...base.columns, { id: 'pick', pointer: '$missing' }] },
    }).join(' ')).toContain('virtual column')
  })
})

describe('extension version arms', () => {
  it('rejects a non-object, a missing version, and a nested version', () => {
    expect(messages('error', { dataSchema: objectSchema, uiSchema: { 'ui:loomtiq': null } }).join(' ')).toContain('must be an object')
    expect(messages('error', { dataSchema: objectSchema, uiSchema: { 'ui:loomtiq': {} } }).join(' ')).toContain('requires version')
    expect(messages('error', {
      dataSchema: objectSchema,
      uiSchema: { title: { 'ui:loomtiq': { version: 1 } } },
    }).join(' ')).toContain('only allowed at the root')
  })
})
