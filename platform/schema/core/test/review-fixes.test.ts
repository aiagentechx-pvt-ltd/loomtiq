import { describe, expect, it } from 'vitest'
import { canonicalJson, checkConsistency, checkEdits, compileDataSchema, contentHash, SchemaCompileError, registerFormat, validateDefinition, validateLookups, validateRecord, validateSubmission } from '../src/index.js'
import { LIMITS } from '../src/limits.js'
import { normalizeNumber } from '../src/canonical.js'
import { sha256Hex } from '../src/sha256.js'
import { deepEqual } from '../src/equal.js'

describe('review fixes', () => {
  it('rejects read-only fields reached through $ref or then', () => {
    const dataSchema = {
      type: 'object',
      properties: { addr: { $ref: '#/definitions/Addr' }, kind: { type: 'string' } },
      definitions: {
        Addr: { type: 'object', properties: { city: { type: 'string', readOnly: true } } },
      },
      allOf: [
        {
          if: { properties: { kind: { const: 'x' } }, required: ['kind'] },
          then: { properties: { locked: { type: 'string', readOnly: true } } },
        },
      ],
    }
    const uiSchema = {
      'ui:loomtiq': {
        version: 1,
        sections: [{ id: 's', title: 'S', columns: 1, fields: ['/addr', '/kind', '/locked', '/addr/city'] }],
      },
    }
    const errors = checkEdits({
      dataSchema,
      uiSchema,
      after: { addr: { city: 'Riverside' }, kind: 'x', locked: 'no' },
    })
    expect(errors.map((error) => error.pointer).sort()).toEqual(['/addr/city', '/locked'])
    expect(errors.every((error) => error.keyword === 'readOnly')).toBe(true)
    const defined = validateDefinition({ dataSchema, uiSchema })
    expect(defined.errors.filter((error) => error.code === 'UNKNOWN_FIELD').map((error) => error.pointer)).toEqual([])
  })

  it('counts a $ref target at the referrer depth, the same as the inline shape', () => {
    const codes = (dataSchema: unknown) =>
      validateDefinition({ dataSchema, uiSchema: {} }).errors.map((error) => error.code)
    expect(codes(inlineDocument(5))).not.toContain('LIMIT')
    expect(codes(refDocument(5))).not.toContain('LIMIT')
    expect(codes(inlineDocument(6)).filter((code) => code === 'LIMIT')).toEqual(['LIMIT'])
    expect(codes(refDocument(6)).filter((code) => code === 'LIMIT')).toEqual(['LIMIT'])
  })

  it('warns on an unknown keyword', () => {
    const typo = validateDefinition({ dataSchema: { type: 'string', minLenght: 1 }, uiSchema: {} })
    expect(typo.warnings.map((warning) => warning.code)).toContain('UNKNOWN_KEYWORD')
    expect(typo.errors).toEqual([])
  })

  it('does not throw when a schema $ref is recursive', async () => {
    const dataSchema = {
      type: 'object',
      properties: {
        child: { $ref: '#/definitions/Node' },
      },
      definitions: {
        Node: {
          type: 'object',
          properties: {
            child: { $ref: '#/definitions/Node' },
            name: { type: 'string', readOnly: true },
          },
        },
      },
    }
    const uiSchema = {}
    const defined = validateDefinition({ dataSchema, uiSchema })
    expect(defined.errors.map((error) => error.code)).toContain('RECURSIVE_REF')
    const edits = checkEdits({ dataSchema, uiSchema, after: { child: { name: 'Alpha', child: { name: 'Beta' } } } })
    expect(edits).toEqual(expect.arrayContaining([expect.objectContaining({ pointer: '/child/name', keyword: 'readOnly' })]))
    const submitted = await validateSubmission({ dataSchema, uiSchema, record: { child: { name: 'Alpha' } } })
    expect(submitted.some((error) => error.keyword === 'readOnly' || error.keyword === 'schema')).toBe(true)
  })

  it('does not throw when an allOf branch $ref points at itself', () => {
    const dataSchema = {
      type: 'object',
      properties: { a: { type: 'string' } },
      definitions: { A: { allOf: [{ $ref: '#/definitions/A' }] } },
      allOf: [{ $ref: '#/definitions/A' }],
    }
    const errors = checkEdits({ dataSchema, uiSchema: {}, after: { a: 'ok', extra: 1 } })
    expect(errors).toEqual([expect.objectContaining({ pointer: '/extra', keyword: 'notEditable' })])
  })

  it('rejects a read-only field declared only in else', () => {
    const dataSchema = {
      type: 'object',
      additionalProperties: false,
      properties: { kind: { type: 'string' } },
      if: { properties: { kind: { const: 'keep' } }, required: ['kind'] },
      else: { properties: { locked: { type: 'string', readOnly: true } } },
    }
    const errors = checkEdits({ dataSchema, uiSchema: {}, after: { kind: 'other', locked: 'x' } })
    expect(errors).toEqual(expect.arrayContaining([expect.objectContaining({ pointer: '/locked', keyword: 'readOnly' })]))
    const uiSchema = {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/kind', '/locked'] }] },
    }
    const defined = validateDefinition({ dataSchema, uiSchema })
    expect(defined.errors.filter((error) => error.pointer === '/locked' || error.pointer.endsWith('/locked'))).toEqual([])
  })

  it('treats a property declared only in else as editable', () => {
    const dataSchema = {
      type: 'object',
      properties: { kind: { type: 'string' } },
      else: { properties: { note: { type: 'string' } } },
    }
    const errors = checkEdits({
      dataSchema,
      uiSchema: {},
      before: { kind: 'a', note: 'x' },
      after: { kind: 'a', note: 'y' },
    })
    expect(errors.filter((error) => error.pointer === '/note')).toEqual([])
  })

  it('rejects unsafe keys in the UI Schema and in grid layout names', () => {
    const uiSchema = Object.create(null) as Record<string, unknown>
    uiSchema.__proto__ = { 'ui:widget': 'text' }
    const grids = Object.create(null) as Record<string, unknown>
    Reflect.set(grids, 'constructor', { schemaVersion: 1, kind: 'grid', id: 'g', columns: [] })
    const report = checkConsistency({
      dataSchema: { type: 'object' },
      uiSchema,
      gridLayouts: grids,
    })
    expect(report.errors.filter((error) => error.code === 'UNSAFE_KEY').length).toBeGreaterThanOrEqual(2)
  })

  it('checks the extra document pointers and duplicate ids', () => {
    const dataSchema = {
      type: 'object',
      properties: {
        city: { type: 'string' },
        qty: { type: 'integer', 'x-loomtiq': { type: 'money', currencyPointer: '/missing-currency' } },
        lines: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string' } } } },
      },
    }
    const uiSchema = {
      'ui:loomtiq': {
        version: 1,
        sections: [
          { id: 'same', title: 'A', columns: 1, fields: ['/city'], notes: [{ after: '/nope', text: 'note' }] },
          { id: 'same', title: 'B', columns: 1, fields: ['/qty'] },
        ],
      },
      city: { 'ui:loomtiq': { visibleWhen: { pointer: '/lines/*/sku', op: 'filled' } } },
      qty: { 'ui:loomtiq': { widget: 'money' } },
    }
    const report = checkConsistency({
      dataSchema,
      uiSchema,
      gridLayout: {
        schemaVersion: 1,
        kind: 'grid',
        id: 'g',
        rowKey: '/absent',
        columns: [
          { id: 'c', pointer: '/city' },
          { id: 'c', pointer: '/qty' },
        ],
        defaultSort: [{ pointer: '/nope', dir: 'asc' }],
        card: { title: 'missing', fields: [] },
      },
    })
    expect(report.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'UNKNOWN_FIELD' }),
        expect.objectContaining({ code: 'POINTER_SCOPE' }),
        expect.objectContaining({ code: 'DUPLICATE_ID', pointer: '#/ui:loomtiq/sections/1' }),
        expect.objectContaining({ code: 'UNKNOWN_FIELD', pointer: '/missing-currency' }),
        expect.objectContaining({ code: 'UNKNOWN_FIELD', pointer: '/absent' }),
        expect.objectContaining({ code: 'DUPLICATE_ID', pointer: '#/columns/1/id' }),
        expect.objectContaining({ code: 'UNKNOWN_FIELD', pointer: '#/card/title' }),
      ]),
    )
    expect(report.errors.some((error) => error.code === 'DUPLICATE_ID' && error.pointer === '')).toBe(false)
    expect(report.errors.some((error) => error.pointer === '/missing')).toBe(false)
  })

  it('rejects a decimal declaration without a scale and a lookup widget without its columns', () => {
    const report = checkConsistency({
      dataSchema: {
        type: 'object',
        properties: { name: { type: 'string', 'x-loomtiq': { type: 'money' } } },
      },
      uiSchema: { name: { 'ui:loomtiq': { widget: 'dataset-lookup' } } },
    })
    expect(report.errors.map((error) => error.message).join(' ')).toMatch(/dataset-lookup/)
    expect(validateDefinition({ dataSchema: { type: 'object', properties: { name: { type: 'string', 'x-loomtiq': { type: 'money' } } } } }).errors).toContainEqual({
      level: 'error',
      code: 'DECIMAL_SCALE',
      pointer: '/name',
      message: 'Money needs a whole-number scale from 0 to 12',
    })
  })

  it('treats an undeclared key as not editable when additionalProperties is not false', () => {
    const errors = checkEdits({
      dataSchema: { type: 'object', properties: { a: { type: 'string' } } },
      uiSchema: {},
      after: { a: 'ok', extra: 1 },
    })
    expect(errors).toEqual([
      expect.objectContaining({
        pointer: '/extra',
        keyword: 'notEditable',
        message: "This field can't be submitted",
      }),
    ])
  })

  it('rejects an undeclared key that changed on an existing record', () => {
    const errors = checkEdits({
      dataSchema: { type: 'object', properties: { a: { type: 'string' } } },
      uiSchema: {},
      before: { a: 'ok', extra: 1 },
      after: { a: 'ok', extra: 2 },
    })
    expect(errors).toEqual([
      expect.objectContaining({
        pointer: '/extra',
        keyword: 'notEditable',
        message: "This field can't be changed",
      }),
    ])
  })

  it('returns a limit error for a very deep record instead of throwing', async () => {
    let deep: unknown = 0
    for (let index = 0; index < 20000; index++) deep = [deep]
    const errors = await validateSubmission({
      dataSchema: { type: 'array' },
      uiSchema: {},
      record: deep,
    })
    expect(errors[0]).toEqual(expect.objectContaining({ keyword: 'limit', message: 'Record is nested too deeply' }))
  })

  it('passes regExp through validateSubmission', async () => {
    let calls = 0
    const errors = await validateSubmission({
      dataSchema: { type: 'string', pattern: '^[0-9]+$' },
      uiSchema: {},
      record: '12',
      regExp: (pattern, flags) => {
        calls += 1
        return new RegExp(pattern, flags)
      },
    })
    expect(errors).toEqual([])
    expect(calls).toBeGreaterThan(0)
  })

  it('rejects a schema default nested past the record depth without throwing', async () => {
    let nested: unknown = { leaf: true }
    for (let index = 0; index < 40; index++) nested = { child: nested }
    const dataSchema = { type: 'string', default: nested }
    const defined = validateDefinition({ dataSchema, uiSchema: {} })
    expect(defined.errors.map((error) => error.message).join(' ')).toMatch(/32/)
    expect(() => compileDataSchema(dataSchema)).toThrow(SchemaCompileError)
    const submitted = await validateSubmission({ dataSchema, uiSchema: {}, record: 'ok' })
    expect(submitted.every((error) => error.pointer === '')).toBe(true)
    expect(submitted.some((error) => error.keyword === 'schema' && /32/.test(error.message))).toBe(true)
  })

  it('turns a canonical schema error into a compile error', () => {
    expect(() => compileDataSchema({ type: 'number', default: Number.NaN })).toThrow(SchemaCompileError)
  })

  it('reports a broken local $ref and a root $ref on their own', () => {
    const broken = validateDefinition({ dataSchema: { $ref: '#/definitions/Missing' }, uiSchema: {} })
    expect(broken.errors).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'BROKEN_REF', pointer: '' })]))
    const root = validateDefinition({ dataSchema: { $ref: '#' }, uiSchema: {} })
    expect(root.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'ROOT_REF', message: 'A $ref to the document root is not allowed' }),
      ]),
    )
    expect(root.errors.some((error) => error.code === 'REMOTE_REF')).toBe(false)
  })

  it('evicts the oldest compiled validator past the cache limit', () => {
    let calls = 0
    const engine = (pattern: string, flags: string) => {
      calls += 1
      return new RegExp(pattern, flags)
    }
    const schemas = Array.from({ length: LIMITS.validatorCacheSize + 1 }, (_, index) => ({
      type: 'string' as const,
      pattern: `^a{${index}}$`,
    }))
    for (const schema of schemas) compileDataSchema(schema, { regExp: engine })
    const filled = calls
    compileDataSchema(schemas.slice(0, 1)[0] ?? { type: 'string' }, { regExp: engine })
    expect(calls).toBeGreaterThan(filled)
  })

  it('reuses a compiled validator for the same regExp function', () => {
    let calls = 0
    const engine = (pattern: string, flags: string) => {
      calls += 1
      return new RegExp(pattern, flags)
    }
    const other = (pattern: string, flags: string) => new RegExp(pattern, flags)
    const schema = { type: 'string', pattern: '^[0-9]+$' }
    compileDataSchema(schema, { regExp: engine })
    const afterFirst = calls
    expect(afterFirst).toBeGreaterThan(0)
    compileDataSchema(schema, { regExp: engine })
    expect(calls).toBe(afterFirst)
    let otherCalls = 0
    compileDataSchema(schema, {
      regExp: (pattern, flags) => {
        otherCalls += 1
        return other(pattern, flags)
      },
    })
    expect(otherCalls).toBeGreaterThan(0)
  })

  it('passes a host regExp engine through and caps format patterns', () => {
    const seen: string[] = []
    const validator = compileDataSchema(
      { type: 'string', pattern: '^[0-9]+$' },
      { regExp: (pattern, flags) => { seen.push(pattern); return new RegExp(pattern, flags) } },
    )
    expect(validateRecord(validator, '12')).toEqual([])
    expect(seen).toContain('^[0-9]+$')
    expect(() => registerFormat('long', new RegExp('a'.repeat(301)))).toThrow(/longer than 300/)
    const longKey = 'a'.repeat(301)
    expect(
      validateDefinition({ dataSchema: { type: 'object', patternProperties: { [longKey]: { type: 'string' } } }, uiSchema: {} }).errors.map(
        (error) => error.code,
      ),
    ).toContain('LIMIT')
  })

  it('hashes standard SHA-256 vectors and rejects an unsafe canonical key', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(deepEqual(-0, 0)).toBe(true)
    expect(Object.is(normalizeNumber(-0), 0)).toBe(true)
    expect(Object.is(normalizeNumber(-0), -0)).toBe(false)
    let nested: unknown = { ok: true }
    for (let index = 0; index < 40; index++) nested = { child: nested }
    expect(() => canonicalJson(nested)).toThrow(TypeError)
    expect(() => canonicalJson(nested)).toThrow(/nested too deeply/)
    const withUnsafe = Object.create(null) as Record<string, unknown>
    withUnsafe.__proto__ = 1
    expect(() => contentHash(withUnsafe)).toThrow(/unsafe key/)
  })

  it('uses the resolver label or the sourceLabels option for lookup access', async () => {
    const dataSchema = { type: 'object', properties: { code: { type: 'string', 'x-loomtiq': { lookup: { source: 'dataset:s', valueColumn: 'code' } } } } }
    const fromResolver = await validateLookups({
      dataSchema,
      record: { code: 'A' },
      resolver: { existing: async () => ({ found: new Set<string>(), denied: true, label: 'Suppliers' }) },
    })
    expect(fromResolver[0]?.message).toBe("You don't have access to Suppliers")
    const fromOption = await validateLookups({
      dataSchema,
      record: { code: 'A' },
      sourceLabels: { 'dataset:s': 'Vendor list' },
      resolver: { existing: async () => ({ found: new Set<string>(), denied: true }) },
    })
    expect(fromOption[0]?.message).toBe("You don't have access to Vendor list")
  })
})

function inlineDocument(levels: number): Record<string, unknown> {
  let node: Record<string, unknown> = { type: 'string' }
  for (let level = 1; level < levels; level++) node = { type: 'object', properties: { child: node } }
  return node
}

function refDocument(levels: number): Record<string, unknown> {
  const definitions: Record<string, unknown> = { [`L${levels}`]: { type: 'string' } }
  for (let level = levels - 1; level >= 2; level--) {
    definitions[`L${level}`] = {
      type: 'object',
      properties: { child: { $ref: `#/definitions/L${level + 1}` } },
    }
  }
  return {
    type: 'object',
    properties: { child: { $ref: '#/definitions/L2' } },
    definitions,
  }
}
