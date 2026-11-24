import { describe, expect, it } from 'vitest'
import { deepEqual } from '../src/equal.js'
import { utf8Bytes } from '../src/utf8.js'
import {
  canonicalJson,
  checkConsistency,
  checkEdits,
  clearFormats,
  compileDataSchema,
  contentHash,
  defaultMessage,
  pathToPointer,
  pointerToPath,
  registerFormat,
  validateDefinition,
  validateLookups,
  validateRecord,
  validateSubmission,
} from '../src/index.js'
import { LIMITS } from '../src/limits.js'

describe('remaining branches', () => {
  it('encodes multibyte UTF-8 and compares structured values', () => {
    const bytes = utf8Bytes('A\u00e9\u20ac\u{1f600}')
    expect(bytes[0]).toBe(65)
    expect(bytes.length).toBeGreaterThan(4)
    expect(contentHash('caf\u00e9')).toMatch(/^[0-9a-f]{64}$/)
    expect(deepEqual([1, { a: 1 }], [1, { a: 1 }])).toBe(true)
    expect(deepEqual([1], [1, 2])).toBe(false)
    expect(deepEqual([1], { 0: 1 })).toBe(false)
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    expect(deepEqual({ a: 1 }, { b: 1 })).toBe(false)
    expect(deepEqual(new Date(), { a: 1 })).toBe(false)
    expect(deepEqual(1, '1')).toBe(false)
  })

  it('rejects documents that are not definitions and schemas Ajv cannot compile', async () => {
    expect(validateDefinition(null).errors[0]?.code).toBe('SCHEMA')
    expect(validateDefinition({}).errors[0]?.code).toBe('SCHEMA')
    const circular: Record<string, unknown> = { type: 'object' }
    circular.self = circular
    expect(validateDefinition({ dataSchema: circular, uiSchema: {} }).errors.map((error) => error.code)).toContain('SCHEMA')
    const broken = await validateSubmission({
      dataSchema: { type: 'string', pattern: '(' },
      uiSchema: {},
      record: 'a',
    })
    expect(broken[0]?.keyword).toBe('schema')
    await expect(validateSubmission({ dataSchema: { type: 'string' }, uiSchema: {}, record: 1n })).resolves.toEqual([
      expect.objectContaining({ keyword: 'limit' }),
    ])
  })

  it('classifies tier B and tier C keywords and unknown annotations', () => {
    const result = validateDefinition({
      dataSchema: {
        $id: 'urn:test',
        writeOnly: true,
        type: ['number', 'boolean'],
        exclusiveMinimum: true,
        items: [{ type: 'string' }],
        additionalProperties: { type: 'string' },
        dependencies: { a: { type: 'object' } },
        format: 'data-url',
        'x-custom': true,
        not: { type: 'null' },
        properties: { name: { type: 'string', minProperties: 1 } },
      },
      uiSchema: {
        'ui:widget': 'file',
        'ui:ObjectFieldTemplate': 'Custom',
        'ui:enableMarkdownInDescription': true,
        name: { 'ui:options': { widget: 'text', enableMarkdownInHelp: true } },
      },
    })
    expect(result.tier).toBe('C')
    expect(result.errors.map((error) => error.code)).toContain('UNSUPPORTED_KEYWORD')
    expect(result.warnings.map((error) => error.code)).toContain('MARKDOWN_IGNORED')
  })

  it('checks widgets, displays, conditional required, and grid layouts', () => {
    const dataSchema = {
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: {
        name: { type: 'string' },
        qty: { type: 'integer', minimum: 0 },
        on: { type: 'boolean' },
        tags: { type: 'array', items: { type: 'string', enum: ['a'] } },
        lines: { type: 'array', items: { type: 'object', properties: { n: { type: 'number' } } } },
        score: { type: 'number' },
        status: { type: 'string', enum: ['open'] },
        ref: { type: 'string', 'x-loomtiq': { lookup: { source: 'dataset:a', valueColumn: 'id' } } },
      },
    }
    const uiSchema = {
      'ui:loomtiq': {
        version: 1,
        sections: [
          {
            id: 's',
            title: 'S',
            columns: 1,
            fields: ['/name', '/qty', '/on', '/tags', '/lines', '/score', '/ref'],
          },
        ],
      },
      name: {
        'ui:widget': 'select',
        'ui:loomtiq': { visibleWhen: { pointer: '/on', op: 'filled' } },
        'ui:title': 'N'.repeat(81),
      },
      qty: { 'ui:widget': 'updown', 'ui:loomtiq': { widget: 'money' } },
      on: { 'ui:loomtiq': { widget: 'switch', display: 'badge' } },
      tags: { 'ui:widget': 'checkboxes', 'ui:loomtiq': { display: 'tags' } },
      lines: { 'ui:loomtiq': { display: 'count' } },
      score: { 'ui:loomtiq': { display: 'confidence' } },
      ref: { 'ui:widget': 'RadioWidget', 'ui:loomtiq': { display: 'lookup', widget: 'dataset-lookup', source: 'dataset:a', valueColumn: 'id' } },
    }
    const report = checkConsistency({ dataSchema, uiSchema }, { widgets: ['hostPicker'], displays: ['spark'] })
    expect(report.errors.map((error) => error.code)).toEqual(
      expect.arrayContaining(['INCOMPATIBLE_WIDGET', 'CONDITIONAL_REQUIRED', 'LIMIT', 'INCOMPATIBLE_DISPLAY']),
    )
    const grid = checkConsistency({
      dataSchema,
      gridLayouts: {
        main: {
          schemaVersion: 1,
          kind: 'grid',
          id: 'g',
          columns: [
            { id: 'a', pointer: '$age' },
            { id: 'b', pointer: '/missing', display: 'text' },
            { id: 'c', pointer: '/name', display: 'currency' },
            { id: 'd', pointer: '/status', display: 'tag', tagRules: [{ match: 'nope', tone: 'red' }] },
          ],
        },
        bad: { schemaVersion: 2 },
        worse: 'nope',
      },
    })
    expect(grid.errors.map((error) => error.code)).toEqual(
      expect.arrayContaining(['UNKNOWN_FIELD', 'INCOMPATIBLE_DISPLAY', 'UNSUPPORTED_VERSION', 'INVALID_EXTENSION']),
    )
    expect(grid.warnings.map((error) => error.code)).toContain('TAG_RULE_NO_MATCH')
    expect(checkConsistency({ dataSchema: { type: 'string' }, uiSchema: [] }).errors.length).toBeGreaterThan(0)
  })

  it('covers create-mode edits, lookups in rows, formats, and the validator cache', async () => {
    const dataSchema = {
      type: 'object',
      properties: {
        id: { type: 'string', readOnly: true, default: 'a' },
        nested: { type: 'object', readOnly: true, properties: { n: { type: 'number', readOnly: true } } },
        rows: {
          type: 'array',
          'x-loomtiq': { fixedRows: true },
          items: {
            type: 'object',
            properties: {
              code: { type: 'string', 'x-loomtiq': { lookup: { source: 'dataset:s', valueColumn: 'code', filter: { column: 'kind', fromPointer: '/kind' } } } },
            },
          },
        },
        kind: { type: 'object' },
      },
    }
    const uiSchema = { 'ui:order': ['id', 'nested', 'rows', 'kind'] }
    expect(checkEdits({ dataSchema: null as unknown as object, uiSchema, after: {} })[0]?.keyword).toBe('schema')
    const created = checkEdits({ dataSchema, uiSchema, after: { id: 'a', nested: { n: 1 } } })
    expect(created.map((error) => error.pointer)).toContain('/nested')
    expect(checkEdits({ dataSchema, uiSchema, before: { rows: 'x' }, after: { rows: [] } }).map((error) => error.pointer)).toContain('/rows')

    const looked = await validateLookups({
      dataSchema,
      record: { kind: { bad: true }, rows: [{ code: 'A' }, { code: '' }] },
      resolver: { existing: async () => ({ found: new Set<string>() }) },
    })
    expect(looked.map((error) => error.keyword)).toContain('lookupFilter')

    const plain = await validateSubmission({
      dataSchema: { type: 'object', properties: { code: { type: 'string', 'x-loomtiq': { lookup: { source: 'dataset:s', valueColumn: 'code' } } } } },
      uiSchema: {},
      record: { code: 'A' },
      resolver: { existing: async () => ({ found: new Set(['A']) }) },
    })
    expect(plain).toEqual([])

    expect(() => registerFormat('bad name', /a/)).toThrow(/not allowed/)
    registerFormat('phone', /^\d+$/)
    const compiled = compileDataSchema({ type: 'string', format: 'phone' }, { formats: { phone: /^\d+$/ } })
    expect(validateRecord(compiled, '12')).toEqual([])
    expect(() => compileDataSchema({ type: 'string' }, { engine: 'other' as 'ajv' })).toThrow(/Unknown validator/)
    clearFormats()

    expect(() => pointerToPath('name')).toThrow(/JSON pointer/)
    expect(pathToPointer(['a'])).toBe('/a')
    expect(() => canonicalJson(undefined)).toThrow(/non-JSON/)
    expect(() => canonicalJson([undefined])).toThrow(/undefined/)
    expect(() => canonicalJson({ a: undefined })).toThrow(/undefined/)
    expect(defaultMessage('type', { type: 'integer' })).toMatch(/whole/)
    expect(defaultMessage('type', { type: 'boolean' })).toMatch(/yes/)
    expect(defaultMessage('type', { type: 'array' })).toMatch(/list/)
    expect(defaultMessage('type', { type: 'object' })).toMatch(/group/)
    expect(defaultMessage('type', { type: 'null' })).toMatch(/empty/)
    expect(defaultMessage('type', { type: 'nope' })).toMatch(/not valid/)
    expect(defaultMessage('format', {})).toMatch(/value/)
    expect(defaultMessage('format', { format: 'uuid' })).toMatch(/UUID/)
    expect(defaultMessage('minProperties', { limit: { n: 1 } })).toContain('{limit}')
    expect(defaultMessage('nope', {})).toMatch(/not valid/)

    for (let index = 0; index < LIMITS.validatorCacheSize + 1; index++) {
      compileDataSchema({ type: 'string', minLength: index })
    }
  })
})
