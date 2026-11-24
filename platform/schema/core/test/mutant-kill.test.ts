import { describe, expect, it } from 'vitest'
import { checkConsistency, checkEdits, collectFields, decimalPattern, isSiblingOrAncestor, placementOf, validateDefinition } from '../src/index.js'

function objectSchema(properties: Record<string, unknown>, required?: string[]) {
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    ...(required ? { required } : {}),
  }
}

const section = (fields: string[]) => ({ id: 'main', title: 'Main', columns: 1 as const, fields })

describe('mutants that must change a consistency result', () => {
  it('keeps a note that follows a real field', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: {
        'ui:loomtiq': {
          version: 1,
          sections: [{ ...section(['/title']), notes: [{ after: '/title', text: 'ok' }, { after: '/missing', text: 'n' }] }],
        },
      },
    })
    expect(report.errors.filter((error) => error.message === 'This note does not follow a field in the Data Schema')).toEqual([
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/missing', message: 'This note does not follow a field in the Data Schema' },
    ])
  })

  it('does not demand a default for a required field that is editable', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }, ['title']),
      uiSchema: { 'ui:loomtiq': { version: 1, purpose: 'submit', sections: [section(['/title'])] } },
    })
    expect(report.errors.filter((error) => error.code === 'READONLY_REQUIRED')).toEqual([])
  })

  it('ignores a non-string ui:field', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { title: { 'ui:field': 1 }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    expect(report.errors.filter((error) => error.code === 'UNKNOWN_UI_FIELD')).toEqual([])
    expect(report.findings.filter((finding) => finding.keyword === 'ui:field')).toEqual([])
  })

  it('names the field extension and keeps the error level', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { title: { 'ui:loomtiq': { extra: true } }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    const extension = report.errors.find((error) => error.pointer === '/title' && error.code === 'INVALID_EXTENSION')
    expect(extension?.level).toBe('error')
    expect(extension?.message).toContain('ui:loomtiq')
  })

  it('does not warn about colour rules when a field has none', () => {
    expect(() => checkConsistency({
      dataSchema: objectSchema({ state: { type: 'string', enum: ['Open'] } }),
      uiSchema: { state: { 'ui:loomtiq': { span: 1 } }, 'ui:loomtiq': { version: 1, sections: [section(['/state'])] } },
    })).not.toThrow()
    const report = checkConsistency({
      dataSchema: objectSchema({ state: { type: 'string', enum: ['Open'] } }),
      uiSchema: { state: { 'ui:loomtiq': { span: 1 } }, 'ui:loomtiq': { version: 1, sections: [section(['/state'])] } },
    })
    expect(report.warnings.filter((warning) => warning.code === 'TAG_RULE_NO_MATCH')).toEqual([])
  })

  it('treats a non-string lookup column as empty when the UI omits it', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({
        title: { type: 'string', 'x-loomtiq': { lookup: { source: 1, valueColumn: 'id' } } },
        cost: { type: 'string', 'x-loomtiq': { lookup: { source: 'vendors', valueColumn: 2 } } },
      }),
      uiSchema: {
        title: { 'ui:loomtiq': { valueColumn: 'id' } },
        cost: { 'ui:loomtiq': { source: 'vendors' } },
      },
    })
    expect(report.errors.filter((error) => error.code === 'LOOKUP_MISMATCH')).toEqual([])
  })

  it('compares a number enum to a string colour rule without throwing', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ state: { type: ['string', 'integer'], enum: [1, 'Open'] } }),
      uiSchema: {
        state: { 'ui:loomtiq': { tagRules: [{ match: 'open', tone: 'green' }] } },
        'ui:loomtiq': { version: 1, sections: [section(['/state'])] },
      },
    })
    expect(report.warnings.filter((warning) => warning.code === 'TAG_RULE_NO_MATCH')).toEqual([])
  })

  it('does not treat a plain Template key as a custom template', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { noteTemplate: true, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    expect(report.findings.filter((finding) => String(finding.keyword).includes('Template'))).toEqual([])
  })

  it('warns for each markdown flag on its own', () => {
    const help = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { 'ui:enableMarkdownInHelp': true, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    const description = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { 'ui:options': { enableMarkdownInDescription: true }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    const markdown = { level: 'warning', code: 'MARKDOWN_IGNORED', pointer: '', message: 'Markdown is shown as plain text' }
    expect(help.warnings.filter((warning) => warning.code === 'MARKDOWN_IGNORED')).toEqual([markdown])
    expect(description.warnings.filter((warning) => warning.code === 'MARKDOWN_IGNORED')).toEqual([markdown])
  })

  it('does not walk inside a ui: object', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { title: { 'ui:widget': { 'ui:notReal': true } }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    expect(report.warnings.filter((warning) => warning.code === 'UNKNOWN_UI_KEY')).toEqual([])
  })

  it('records the pointer of a decimal declaration on items, branches, and definitions', () => {
    const money = { type: 'number', 'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 } }
    const report = validateDefinition({
      dataSchema: {
        ...objectSchema({
          rows: { type: 'array', items: money },
          choice: { if: { type: 'string' }, then: money, else: money },
        }),
        allOf: [money],
        definitions: { price: money },
      },
    })
    const typeErrors = report.errors.filter((error) => error.code === 'DECIMAL_TYPE')
    expect(typeErrors.map((error) => error.pointer).sort()).toEqual([
      '/allOf/0',
      '/choice/else',
      '/choice/then',
      '/definitions/price',
      '/rows/*',
    ])
    expect(typeErrors.every((error) => error.level === 'error')).toBe(true)
  })

  it('rejects a decimal on null alone or on a number, and allows a nullable string', () => {
    const pattern = decimalPattern(2)
    const extension = { type: 'money', currency: 'USD', scale: 2 }
    const report = validateDefinition({
      dataSchema: objectSchema({
        empty: { type: ['null'], pattern, 'x-loomtiq': extension },
        cost: { type: ['number', 'null'], pattern, 'x-loomtiq': extension },
        fine: { type: ['string', 'null'], pattern, 'x-loomtiq': extension },
      }),
    })
    expect(report.errors.filter((error) => error.code === 'DECIMAL_TYPE').map((error) => error.pointer)).toEqual(['/empty', '/cost'])
  })

  it('warns for an object union and not for a string union', () => {
    const report = checkConsistency({
      dataSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: ['string'] },
          box: { type: ['object', 'null'], properties: { city: { type: 'string' } } },
        },
      },
    })
    expect(report.warnings.filter((warning) => warning.code === 'IMPLICIT_ADDITIONAL_PROPERTIES').map((warning) => warning.pointer)).toEqual(['/box'])
  })

  it('keeps the error level when an x-loomtiq extension fails to parse', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string', 'x-loomtiq': { nope: true } } }),
    })
    expect(report.errors.find((error) => error.pointer === '/title')).toMatchObject({
      level: 'error',
      code: 'INVALID_EXTENSION',
    })
  })

  it('still checks a field after the same $ref was used to collect names', () => {
    const edits = checkEdits({
      dataSchema: {
        type: 'object',
        properties: { title: { $ref: '#/definitions/box' } },
        allOf: [{ $ref: '#/definitions/box' }],
        definitions: { box: { type: 'object', properties: { name: { type: 'string' } } } },
      },
      uiSchema: {},
      after: { title: { name: 'A', extra: 1 } },
    })
    expect(edits).toEqual([
      { pointer: '/title/extra', keyword: 'notEditable', message: "This field can't be submitted", params: {} },
    ])
  })

  it('ignores a symbol schema value', () => {
    const dataSchema = objectSchema({ title: { type: 'string' } }) as { properties: Record<string, unknown> }
    dataSchema.properties.mark = Symbol('x')
    expect(() => checkConsistency({ dataSchema })).not.toThrow()
  })

  it('does not apply colour rules to a column that has none', () => {
    const report = checkConsistency({
      dataSchema: objectSchema({ state: { type: 'string', enum: ['Open'] } }),
      gridLayout: {
        schemaVersion: 1,
        kind: 'grid',
        id: 'main',
        columns: [{ id: 'state', pointer: '/state' }],
      },
    })
    expect(report.warnings.filter((warning) => warning.code === 'TAG_RULE_NO_MATCH')).toEqual([])
  })
})

describe('mutants that must change an edit or a placement', () => {
  it('allows the first fixed-row array and ignores an extension that is not fixedRows', () => {
    const fixed = objectSchema({
      rows: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { fixedRows: true } },
    })
    expect(checkEdits({ dataSchema: fixed, uiSchema: { 'ui:order': ['rows'] }, after: { rows: ['a'] } }).map((error) => error.message)).not.toContain("Rows can't be added or removed")
    const priced = objectSchema({
      rows: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { currency: 'USD' } },
    })
    expect(checkEdits({
      dataSchema: priced,
      uiSchema: { 'ui:order': ['rows'] },
      before: { rows: ['a'] },
      after: { rows: ['a', 'b'] },
    }).map((error) => error.message)).not.toContain("Rows can't be added or removed")
  })

  it('rejects a read-only or unshown value that appears on edit', () => {
    const readOnly = objectSchema({ id: { type: 'string', readOnly: true } })
    expect(checkEdits({
      dataSchema: readOnly,
      uiSchema: { 'ui:order': ['id'] },
      before: {},
      after: { id: 'new' },
    })).toEqual([{ pointer: '/id', keyword: 'readOnly', message: "This field can't be changed", params: {} }])
    const hidden = objectSchema({ secret: { type: 'string' }, title: { type: 'string' } })
    expect(checkEdits({
      dataSchema: hidden,
      uiSchema: { 'ui:order': ['title'] },
      before: { title: 'T' },
      after: { title: 'T', secret: 'x' },
    })).toEqual([{ pointer: '/secret', keyword: 'notEditable', message: "This field can't be changed", params: {} }])
  })

  it('rejects an unshown child when its parent is on the form', () => {
    const nested = objectSchema({ box: objectSchema({ name: { type: 'string' } }) })
    expect(checkEdits({
      dataSchema: nested,
      uiSchema: { 'ui:loomtiq': { version: 1, sections: [section(['/box'])] } },
      before: { box: { name: 'A' } },
      after: { box: { name: 'B' } },
    })).toEqual([{ pointer: '/box/name', keyword: 'notEditable', message: "This field can't be changed", params: {} }])
    const lines = objectSchema({
      lines: {
        type: 'array',
        items: objectSchema({ sku: { type: 'string' }, qty: { type: 'number' } }),
      },
    })
    const uiSchema = {
      'ui:loomtiq': { version: 1, sections: [section(['/lines'])] },
      lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'qty' }] } } },
    }
    expect(checkEdits({
      dataSchema: lines,
      uiSchema,
      before: { lines: [{ sku: 'A', qty: 1 }] },
      after: { lines: [{ sku: 'B', qty: 1 }] },
    })).toEqual([{ pointer: '/lines/0/sku', keyword: 'notEditable', message: "This field can't be changed", params: {} }])
  })

  it('accepts an object that declares no properties', () => {
    expect(checkEdits({
      dataSchema: { type: 'object', additionalProperties: false },
      uiSchema: {},
      after: { extra: 1 },
    })).toEqual([])
  })

  it('does not copy read-only or fixedRows from a branch that lacks them', () => {
    const plain = collectFields({
      allOf: [
        { type: 'object', properties: { title: { type: 'string' } } },
        { type: 'object', properties: { title: { type: 'string' } } },
      ],
    })
    expect(plain.find((field) => field.name === 'title')?.schema.readOnly).toBeUndefined()
    const priced = collectFields({
      allOf: [
        { type: 'object', properties: { row: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { currency: 'USD' } } } },
        { type: 'object', properties: { row: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { currency: 'USD' } } } },
      ],
    })
    expect(priced.find((field) => field.pointer === '/row')?.schema['x-loomtiq']).toEqual({ currency: 'USD' })
  })

  it('matches a section field that has no leading slash', () => {
    const placed = placementOf(objectSchema({ note: { type: 'string' } }), {
      'ui:loomtiq': { version: 1, sections: [section(['note'])] },
      'ui:order': ['note'],
    })
    expect(placed.orderMismatch).toBe(false)
    expect(placed.unknown).toContain('note')
  })

  it('reports an array position that is not a field', () => {
    const placed = placementOf(
      objectSchema({ lines: { type: 'array', items: objectSchema({ sku: { type: 'string' } }) } }),
      { 'ui:loomtiq': { version: 1, sections: [section(['/lines/0'])] } },
    )
    expect(placed.unknown).toContain('/lines/0')
  })

  it('does not treat a starred field as a different field with the same suffix', () => {
    expect(isSiblingOrAncestor('/x/*/y', '/x/y')).toBe(false)
    expect(isSiblingOrAncestor('/a/b', '/a/b/c')).toBe(false)
  })
})
