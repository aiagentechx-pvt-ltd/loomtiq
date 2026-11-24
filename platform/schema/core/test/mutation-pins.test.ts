import { describe, expect, it } from 'vitest'
import { checkConsistency, checkEdits, collectFields, isHiddenWidget, isSiblingOrAncestor, placementOf, readFlag, shownSet, uiAt, validateSubmission } from '../src/index.js'
import { LIMITS } from '../src/limits.js'
import { nestedTooDeep, recordGuards } from '../src/guards.js'
import { findUnsafeKeys } from '../src/unsafe.js'
import { escapeSegment, getByPointer, parentPointer, pathToPointer, pointerToPath } from '../src/pointer.js'
import { normalizePointer } from '../src/placement.js'

function objectSchema(properties: Record<string, unknown>, required?: string[], additional = false) {
  return {
    type: 'object',
    additionalProperties: additional,
    properties,
    ...(required ? { required } : {}),
  }
}

function chain(depth: number, leaf: unknown = 'leaf'): unknown {
  let value = leaf
  for (let level = 0; level < depth; level += 1) value = { child: value }
  return value
}

function own(key: string, value: unknown): Record<string, unknown> {
  const record = Object.create(null) as Record<string, unknown>
  Object.defineProperty(record, key, { value, enumerable: true, writable: true, configurable: true })
  return record
}

const section = (fields: string[], id = 'main') => ({ id, title: 'Main', columns: 1 as const, fields })

describe('mutation pins: pointers, guards, unsafe keys', () => {
  it('reads canonical pointers and rejects the others', () => {
    const value = { a: [{ 'b/c': 1, 'd~e': 2 }, 3, 4] }
    expect(pathToPointer([])).toBe('')
    expect(pathToPointer(['a', 0, 'b/c'])).toBe('/a/0/b~1c')
    expect(escapeSegment('a~b/c')).toBe('a~0b~1c')
    expect(pointerToPath('/a/0/b~1c')).toEqual(['a', '0', 'b/c'])
    expect(pointerToPath('')).toEqual([])
    expect(() => pointerToPath('a')).toThrow('A JSON pointer must be empty or start with /')
    expect(parentPointer('')).toBe('')
    expect(parentPointer('abc')).toBe('')
    expect(parentPointer('/a')).toBe('')
    expect(parentPointer('/a/b')).toBe('/a')
    expect(parentPointer('/a/b/c')).toBe('/a/b')
    expect(parentPointer('//a')).toBe('/')
    expect(getByPointer(value, '')).toEqual({ found: true, value })
    expect(getByPointer(value, '/a/0/b~1c')).toEqual({ found: true, value: 1 })
    expect(getByPointer(value, '/missing')).toEqual({ found: false, value: undefined })
    expect(getByPointer(Object.create({ inherited: 1 }), '/inherited')).toEqual({ found: false, value: undefined })
    const rows = Array.from({ length: 101 }, (_, index) => index)
    expect(getByPointer(rows, '/0')).toEqual({ found: true, value: 0 })
    expect(getByPointer(rows, '/10')).toEqual({ found: true, value: 10 })
    expect(getByPointer(rows, '/100')).toEqual({ found: true, value: 100 })
    expect(getByPointer(rows, '/1')).toEqual({ found: true, value: 1 })
    expect(getByPointer(rows, '/01')).toEqual({ found: false, value: undefined })
    expect(getByPointer(rows, '/00')).toEqual({ found: false, value: undefined })
    expect(getByPointer(rows, '/0a')).toEqual({ found: false, value: undefined })
    expect(getByPointer(rows, '/x0')).toEqual({ found: false, value: undefined })
    expect(getByPointer(rows, '/-1')).toEqual({ found: false, value: undefined })
    expect(getByPointer(rows, '/101')).toEqual({ found: false, value: undefined })
    expect(getByPointer(rows, '/1/extra')).toEqual({ found: false, value: undefined })
    expect(getByPointer(null, '/a')).toEqual({ found: false, value: undefined })
  })

  it('stops at the depth boundary for objects and arrays', () => {
    expect(nestedTooDeep(chain(31))).toBe(false)
    expect(nestedTooDeep(chain(32))).toBe(true)
    let rows: unknown = ['x']
    for (let level = 1; level < 31; level += 1) rows = [rows]
    expect(nestedTooDeep(rows)).toBe(false)
    rows = [rows]
    expect(nestedTooDeep(rows)).toBe(true)
    expect(nestedTooDeep('x')).toBe(false)
    expect(nestedTooDeep('x', 1)).toBe(false)
    expect(nestedTooDeep(chain(1), 1)).toBe(true)
    const accessor = Object.create(null) as Record<string, unknown>
    Object.defineProperty(accessor, 'boom', { enumerable: true, get() { throw new Error('getter') } })
    accessor.child = 'ok'
    expect(nestedTooDeep(accessor)).toBe(false)
  })

  it('reports guard failures with the exact limit text', () => {
    const deep = recordGuards(chain(32), LIMITS.maxRecordBytes)
    expect(deep).toEqual([{ pointer: '', keyword: 'limit', message: 'Record is nested too deeply', params: { limit: LIMITS.maxRecordDepth } }])
    let overflow: unknown = 0
    for (let index = 0; index < 20000; index += 1) overflow = [overflow]
    expect(recordGuards(overflow, LIMITS.maxRecordBytes)).toEqual([
      { pointer: '', keyword: 'limit', message: 'Record is nested too deeply', params: { limit: LIMITS.maxRecordDepth } },
    ])
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(recordGuards(circular, LIMITS.maxRecordBytes)).toEqual([
      { pointer: '', keyword: 'limit', message: 'Record is not serialisable JSON', params: {} },
    ])
    const exact = { title: 'x' }
    const bytes = new TextEncoder().encode(JSON.stringify(exact)).length
    expect(recordGuards(exact, bytes)).toEqual([])
    expect(recordGuards(exact, bytes - 1)).toEqual([
      { pointer: '', keyword: 'limit', message: 'Record is too large', params: { limit: bytes - 1 } },
    ])
    const key = own('__proto__', { polluted: true })
    expect(recordGuards(key, LIMITS.maxRecordBytes)).toEqual([
      { pointer: '/__proto__', keyword: 'unsafeKey', message: 'This field name is not allowed', params: { key: '__proto__' } },
    ])
    const row = own('constructor', 1)
    expect(findUnsafeKeys([row, own('prototype', 1)])).toEqual([
      { pointer: '/1/prototype', key: 'prototype' },
      { pointer: '/0/constructor', key: 'constructor' },
    ])
    const accessor = Object.create(null) as Record<string, unknown>
    Object.defineProperty(accessor, 'boom', { enumerable: true, get() { return 1 } })
    accessor.ok = own('__proto__', 1)
    expect(recordGuards(accessor, LIMITS.maxRecordBytes)).toEqual([
      { pointer: '/ok/__proto__', keyword: 'unsafeKey', message: 'This field name is not allowed', params: { key: '__proto__' } },
    ])
    expect(recordGuards({ box: [Array.from({ length: LIMITS.maxArrayRows + 1 }, () => 1)] }, LIMITS.maxRecordBytes)).toEqual([
      { pointer: '/box/0', keyword: 'limit', message: 'Too many rows', params: { limit: LIMITS.maxArrayRows } },
    ])
    const rows = Array.from({ length: LIMITS.maxArrayRows }, () => 1)
    expect(recordGuards({ rows }, LIMITS.maxRecordBytes).filter((error) => error.message === 'Too many rows')).toEqual([])
    expect(recordGuards({ rows: [...rows, 1] }, LIMITS.maxRecordBytes)).toEqual([
      { pointer: '/rows', keyword: 'limit', message: 'Too many rows', params: { limit: LIMITS.maxArrayRows } },
    ])
  })
})

describe('mutation pins: placement and edits', () => {
  it('merges fields from $ref, allOf, then, and else', () => {
    const fields = collectFields({
      type: 'object',
      required: ['title', 1],
      properties: {
        title: { type: 'string' },
        bad: null,
        a: { $ref: '#/definitions/name' },
        b: { $ref: '#/definitions/name' },
      },
      allOf: [{ required: ['title'], properties: { extra: { type: 'string', readOnly: true } } }],
      then: { properties: { later: { type: 'number' } } },
      else: { properties: { other: { type: 'integer', 'x-loomtiq': { fixedRows: true } } } },
      definitions: { name: { type: 'string' } },
    })
    const byName = new Map(fields.map((field) => [field.name, field]))
    expect(byName.get('title')?.required).toBe(true)
    expect(byName.get('a')?.schema.type).toBe('string')
    expect(byName.get('b')?.schema.type).toBe('string')
    expect(byName.has('bad')).toBe(false)
    expect(byName.get('extra')?.schema.readOnly).toBe(true)
    expect(byName.get('later')?.pointer).toBe('/later')
    expect(byName.get('other')?.schema['x-loomtiq']).toEqual({ fixedRows: true })
    const merged = collectFields({
      allOf: [
        { type: 'object', properties: { row: { type: 'array', items: { type: 'string' } } } },
        { type: 'object', properties: { row: { type: 'array', readOnly: true, 'x-loomtiq': { fixedRows: true }, items: { type: 'string' } } } },
      ],
    })
    expect(merged.find((field) => field.pointer === '/row')?.schema.readOnly).toBe(true)
    expect(merged.find((field) => field.pointer === '/row')?.schema['x-loomtiq']).toEqual({ fixedRows: true })
    const kept = collectFields({
      allOf: [
        { type: 'object', properties: { row: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { currency: 'USD' } } } },
        { type: 'object', properties: { row: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { fixedRows: true } } } },
      ],
    })
    expect(kept.find((field) => field.pointer === '/row')?.schema['x-loomtiq']).toEqual({ currency: 'USD', fixedRows: true })
    const nestedItems = collectFields({
      type: 'object',
      properties: { box: { type: 'array', items: { $ref: '#/definitions/tag' } } },
      definitions: { tag: { type: 'string', readOnly: true } },
    })
    expect(nestedItems.find((field) => field.pointer === '/box/*')?.schema.type).toBe('string')
    const rootItems = collectFields({ type: 'array', items: { type: 'string', readOnly: true } })
    expect(rootItems).toEqual([{ pointer: '/*', name: '*', required: false, schema: { type: 'string', readOnly: true } }])
    expect(() => collectFields({ type: 'array', items: { $ref: '#/definitions/missing' } })).not.toThrow()
    const optional = collectFields({
      allOf: [
        { type: 'object', properties: { title: { type: 'string' } } },
        { type: 'object', properties: { title: { type: 'string' } } },
      ],
    })
    expect(optional.find((field) => field.name === 'title')?.required).toBe(false)
  })

  it('places sections, order, hidden widgets, and canonical indexes', () => {
    const dataSchema = objectSchema({
      title: { type: 'string' },
      note: { type: 'string' },
      lines: { type: 'array', items: objectSchema({ sku: { type: 'string' }, qty: { type: 'number' } }) },
    })
    const uiSchema = {
      'ui:loomtiq': { version: 1, sections: [section(['/title', '/missing', 'note', '/note', '/title', '/lines'])] },
      'ui:order': ['title'],
      note: { 'ui:widget': 'hidden' },
      lines: { items: { sku: { 'ui:title': 'SKU' } }, 'ui:loomtiq': { grid: { columns: [{ field: '/sku' }, { field: 1 }, { nope: true }] } } },
    }
    const placed = placementOf(dataSchema, uiSchema)
    expect(placed.hasSections).toBe(true)
    expect(placed.orderMismatch).toBe(true)
    expect(placed.unknown).toEqual(['/missing', 'note'])
    expect(placed.duplicates).toEqual(['/title'])
    expect([...placed.hidden]).toEqual(['/note'])
    expect(placed.placed.has('/lines/*/sku')).toBe(true)
    expect(placed.placed.has('/lines/*/qty')).toBe(false)
    expect(uiAt(uiSchema, '/lines/0/sku')).toMatchObject({ 'ui:title': 'SKU' })
    expect(uiAt(uiSchema, '/lines/*/sku')).toMatchObject({ 'ui:title': 'SKU' })
    expect(uiAt(uiSchema, '/lines/01/sku')).toBeUndefined()
    expect(uiAt(uiSchema, '/lines/100/sku')).toMatchObject({ 'ui:title': 'SKU' })
    expect(uiAt(null, '/title')).toBeUndefined()
    expect(uiAt({ title: 'Name' }, '/title')).toBeUndefined()
    expect(normalizePointer(dataSchema, 'title')).toBeUndefined()
    expect(normalizePointer(dataSchema, '/missing')).toBeUndefined()
    expect(normalizePointer(dataSchema, '/lines/10/sku')).toBe('/lines/*/sku')
    expect(normalizePointer(dataSchema, '/lines/01/sku')).toBeUndefined()
    expect(readFlag({ 'ui:widget': 'text', 'ui:options': { widget: 'hidden' } }, 'widget')).toBe('text')
    expect(readFlag({ 'ui:options': { help: 'Hint' } }, 'help')).toBe('Hint')
    expect(readFlag({ 'ui:options': { help: 'Hint' } }, 'widget')).toBeUndefined()
    expect(readFlag({}, 'widget')).toBeUndefined()
    expect(isHiddenWidget(undefined)).toBe(false)
    expect(isHiddenWidget({ 'ui:widget': 'hidden' })).toBe(true)
    expect(isHiddenWidget({ 'ui:widget': 'text' })).toBe(false)
    const open = placementOf(dataSchema, { 'ui:order': ['title', '*'] })
    expect(open.hasSections).toBe(false)
    expect(open.orderMismatch).toBe(false)
    expect(open.placed.has('/title')).toBe(true)
    expect(open.placed.has('/note')).toBe(true)
    const picked = placementOf(dataSchema, { 'ui:order': ['title', 1, 'nope'] })
    expect(picked.placed.has('/title')).toBe(true)
    expect(picked.placed.has('/note')).toBe(false)
    const bare = placementOf(dataSchema, undefined)
    expect(bare.placed.has('/title')).toBe(true)
    expect(shownSet(dataSchema, uiSchema).has('/note')).toBe(false)
    expect(shownSet(dataSchema, uiSchema).has('/title')).toBe(true)
  })

  it('decides sibling and ancestor pointers', () => {
    expect(isSiblingOrAncestor('/ship/city', 'ship')).toBe(false)
    expect(isSiblingOrAncestor('/ship/city', '/lines/*/sku')).toBe(false)
    expect(isSiblingOrAncestor('/ship/city', '/lines/0/sku')).toBe(false)
    expect(isSiblingOrAncestor('/ship/city', '/ship/city')).toBe(false)
    expect(isSiblingOrAncestor('/ship/city', '/ship/code')).toBe(true)
    expect(isSiblingOrAncestor('/ship/city', '/title')).toBe(true)
    expect(isSiblingOrAncestor('/title', '/ship/city')).toBe(false)
    expect(isSiblingOrAncestor('/ship/city/code', '/ship/zip')).toBe(true)
    expect(isSiblingOrAncestor('/ship/city', '/bill/zip')).toBe(false)
    expect(isSiblingOrAncestor('/a', '/b')).toBe(true)
    expect(isSiblingOrAncestor('/a/b/c', '/a/b/d')).toBe(true)
    expect(isSiblingOrAncestor('/lines/*/sku', '/title')).toBe(true)
    expect(isSiblingOrAncestor('/p/a/b', '/a/c')).toBe(false)
  })

  it('rejects edits with the exact read-only and not-editable text', () => {
    const schema = objectSchema({
      title: { type: 'string' },
      box: objectSchema({ name: { type: 'string', readOnly: true } }, undefined, false),
    })
    ;(schema.properties.box as Record<string, unknown>).readOnly = true
    const changed = checkEdits({ dataSchema: schema, uiSchema: { 'ui:order': ['title', 'box'] }, before: { box: { name: 'A' } }, after: { box: { name: 'B' } } })
    expect(changed).toEqual([{ pointer: '/box', keyword: 'readOnly', message: "This field can't be changed", params: {} }])
    const childOnly = objectSchema({ box: objectSchema({ name: { type: 'string', readOnly: true } }) })
    expect(checkEdits({
      dataSchema: childOnly,
      uiSchema: { 'ui:order': ['box'] },
      before: { box: { name: 'A' } },
      after: { box: { name: 'B' } },
    })).toEqual([{ pointer: '/box/name', keyword: 'readOnly', message: "This field can't be changed", params: {} }])
    const withDefault = objectSchema({ id: { type: 'string', readOnly: true, default: 'gen' } })
    expect(checkEdits({ dataSchema: withDefault, uiSchema: {}, after: { id: 'gen' } })).toEqual([])
    expect(checkEdits({ dataSchema: withDefault, uiSchema: {}, after: { id: 'other' } })).toEqual([
      { pointer: '/id', keyword: 'readOnly', message: "This field can't be changed", params: {} },
    ])
    const hidden = objectSchema({
      title: { type: 'string' },
      box: objectSchema({ name: { type: 'string' } }),
    })
    expect(checkEdits({ dataSchema: hidden, uiSchema: { 'ui:order': ['title'] }, after: { title: 'T', box: { name: 'A' } } })).toEqual([
      { pointer: '/box', keyword: 'notEditable', message: "This field can't be submitted", params: {} },
    ])
    expect(checkEdits({
      dataSchema: hidden,
      uiSchema: { 'ui:order': ['title'] },
      before: { title: 'T', box: { name: 'A' } },
      after: { title: 'T', box: { name: 'B' } },
    })).toEqual([{ pointer: '/box', keyword: 'notEditable', message: "This field can't be changed", params: {} }])
    const lines = objectSchema({
      rows: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { fixedRows: true } },
    })
    expect(checkEdits({ dataSchema: lines, uiSchema: { 'ui:order': ['rows'] }, before: { rows: ['a'] }, after: { rows: ['a', 'b'] } })).toEqual([
      { pointer: '/rows', keyword: 'notEditable', message: "Rows can't be added or removed", params: {} },
    ])
    expect(checkEdits({ dataSchema: lines, uiSchema: { 'ui:order': ['rows'] }, before: { rows: ['a'] }, after: { rows: ['b'] } })).toEqual([])
    const lockedRows = objectSchema({
      rows: { type: 'array', readOnly: true, items: { type: 'string' }, 'x-loomtiq': { fixedRows: true } },
    })
    expect(checkEdits({ dataSchema: lockedRows, uiSchema: {}, before: { rows: ['a'] }, after: { rows: ['a', 'b'] } }).map((error) => error.message)).toEqual([
      "This field can't be changed",
    ])
    const open = {
      type: 'object',
      properties: { title: { type: 'string' } },
      allOf: [{ properties: { extra: { type: 'string' } } }],
      then: { properties: { later: { type: 'string' } } },
      else: { properties: { other: { type: 'string' } } },
    }
    expect(checkEdits({ dataSchema: open, uiSchema: {}, after: { title: 'T', extra: 'E', later: 'L', other: 'O' } })).toEqual([])
    const nested = {
      type: 'object',
      additionalProperties: false,
      properties: { box: { type: 'object', properties: { name: { type: 'string' } } } },
    }
    expect(checkEdits({ dataSchema: nested, uiSchema: {}, after: { box: { name: 'A', extra: 1 } } })).toEqual([
      { pointer: '/box/extra', keyword: 'notEditable', message: "This field can't be submitted", params: {} },
    ])
    expect(checkEdits({
      dataSchema: nested,
      uiSchema: {},
      before: { box: { name: 'A', extra: 1 } },
      after: { box: { name: 'A', extra: 2 } },
    })).toEqual([{ pointer: '/box/extra', keyword: 'notEditable', message: "This field can't be changed", params: {} }])
    expect(checkEdits({
      dataSchema: nested,
      uiSchema: {},
      before: { box: { name: 'A', extra: 1 } },
      after: { box: { name: 'A', extra: 1 } },
    })).toEqual([])
    const table = objectSchema({
      rows: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string' } } } },
    })
    expect(checkEdits({ dataSchema: table, uiSchema: {}, after: { rows: [{ sku: 'A', extra: 1 }] } })).toEqual([
      { pointer: '/rows/0/extra', keyword: 'notEditable', message: "This field can't be submitted", params: {} },
    ])
    expect(checkEdits({ dataSchema: null, uiSchema: {}, after: own('__proto__', 1) })).toEqual([
      { pointer: '/__proto__', keyword: 'unsafeKey', message: 'This field name is not allowed', params: { key: '__proto__' } },
      { pointer: '', keyword: 'schema', message: 'Data Schema must be an object', params: {} },
    ])
    expect(checkEdits({ dataSchema: objectSchema({}), uiSchema: {}, after: chain(33) })).toEqual([
      { pointer: '', keyword: 'limit', message: 'Record is nested too deeply', params: { limit: LIMITS.maxRecordDepth } },
    ])
    const swapped = objectSchema({
      rows: { type: 'array', items: { type: 'string' }, 'x-loomtiq': { fixedRows: true } },
    })
    expect(checkEdits({ dataSchema: swapped, uiSchema: { 'ui:order': ['rows'] }, before: { rows: { nope: true } }, after: { rows: { nope: true } } })).toEqual([])
    expect(checkEdits({ dataSchema: swapped, uiSchema: { 'ui:order': ['rows'] }, before: {}, after: {} })).toEqual([])
    expect(checkEdits({ dataSchema: swapped, uiSchema: { 'ui:order': ['rows'] }, before: {}, after: { rows: ['a'] } })).toEqual([
      { pointer: '/rows', keyword: 'notEditable', message: "Rows can't be added or removed", params: {} },
    ])
  })
})

describe('mutation pins: consistency messages', () => {
  it('names a missing data schema and an implicit object', () => {
    expect(checkConsistency(null)).toEqual({
      errors: [{ level: 'error', code: 'SCHEMA', pointer: '', message: 'Data Schema must be an object' }],
      warnings: [],
      tier: 'C',
      findings: [],
    })
    expect(checkConsistency({ dataSchema: [] }).errors).toEqual([
      { level: 'error', code: 'SCHEMA', pointer: '', message: 'Data Schema must be an object' },
    ])
    const implicit = checkConsistency({ dataSchema: { type: 'object', properties: { title: { type: 'string' } } } })
    expect(implicit.warnings).toEqual([
      { level: 'warning', code: 'IMPLICIT_ADDITIONAL_PROPERTIES', pointer: '', message: 'This object does not set additionalProperties to false' },
    ])
    expect(implicit.tier).toBe('A')
    expect(implicit.findings).toEqual([])
    const nested = checkConsistency({
      dataSchema: objectSchema({
        box: { type: 'object', properties: { name: { type: 'string' } } },
        rows: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string' } } } },
      }),
    })
    expect(nested.warnings.map((warning) => warning.pointer)).toEqual(['/box', '/rows/*'])
  })

  it('names unsafe keys, text limits, and read-only submit fields', () => {
    const ui = own('__proto__', { 'ui:title': 'X' })
    const report = checkConsistency({ dataSchema: objectSchema({ title: { type: 'string' } }), uiSchema: ui })
    expect(report.errors).toContainEqual({ level: 'error', code: 'UNSAFE_KEY', pointer: '/__proto__', message: 'Field name "__proto__" is not allowed' })
    const grid = own('constructor', { schemaVersion: 1 })
    expect(checkConsistency({ dataSchema: objectSchema({}), gridLayout: grid }).errors).toContainEqual({
      level: 'error', code: 'UNSAFE_KEY', pointer: '/constructor', message: 'Field name "constructor" is not allowed',
    })
    const grids = own('prototype', {})
    expect(checkConsistency({ dataSchema: objectSchema({}), gridLayouts: grids }).errors).toContainEqual({
      level: 'error', code: 'UNSAFE_KEY', pointer: '/prototype', message: 'Field name "prototype" is not allowed',
    })
    const label = 'x'.repeat(LIMITS.maxLabelLength)
    const help = 'h'.repeat(LIMITS.maxHelpLength)
    const placeholder = 'p'.repeat(LIMITS.maxPlaceholderLength)
    const atLimit = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string', title: label } }),
      uiSchema: { title: { 'ui:options': { help }, 'ui:placeholder': placeholder } },
    })
    expect(atLimit.errors.filter((error) => error.code === 'LIMIT')).toEqual([])
    const over = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string', title: `${label}!` } }),
      uiSchema: { title: { 'ui:title': `${label}!`, 'ui:help': `${help}!`, 'ui:placeholder': `${placeholder}!` } },
    })
    expect(over.errors).toEqual([
      { level: 'error', code: 'LIMIT', pointer: '/title', message: `Label is longer than ${LIMITS.maxLabelLength} characters` },
      { level: 'error', code: 'LIMIT', pointer: '/title', message: `Help is longer than ${LIMITS.maxHelpLength} characters` },
      { level: 'error', code: 'LIMIT', pointer: '/title', message: `Placeholder is longer than ${LIMITS.maxPlaceholderLength} characters` },
    ])
    const submit = checkConsistency({
      dataSchema: objectSchema({ id: { type: 'string', readOnly: true }, ok: { type: 'string', readOnly: true, default: 'gen' } }, ['id', 'ok']),
      uiSchema: { 'ui:loomtiq': { version: 1, purpose: 'submit', sections: [section(['/id', '/ok'])] } },
    })
    expect(submit.errors).toEqual([
      { level: 'error', code: 'READONLY_REQUIRED', pointer: '/id', message: 'A required read-only field needs a default' },
    ])
  })

  it('checks sections, widgets, lookups, and scope', () => {
    const dataSchema = objectSchema({
      title: { type: 'string', enum: ['Open', 'Shut'] },
      note: { type: 'string' },
      qty: { type: 'number' },
      ship: objectSchema({ city: { type: 'string' } }),
      lines: { type: 'array', items: objectSchema({ sku: { type: 'string' }, qty: { type: 'number' } }) },
      vendor: { type: 'string', enum: ['Open'], 'x-loomtiq': { lookup: { source: 'vendors', valueColumn: 'id' } } },
    }, ['title'])
    const broken = checkConsistency({
      dataSchema,
      uiSchema: {
        'ui:loomtiq': { version: 1, extra: true, sections: [section(['/missing'])] },
        'ui:order': ['missing'],
      },
    })
    expect(broken.errors.map((error) => error.code)).toEqual(['INVALID_EXTENSION'])
    const form = checkConsistency({
      dataSchema,
      uiSchema: {
        'ui:loomtiq': {
          version: 1,
          sections: [
            { ...section(['/title', '/missing', '/title'], 'main'), notes: [{ after: '/missing', text: 'n' }, { after: '/title', text: 'ok' }] },
            section(['/note'], 'main'),
          ],
        },
        'ui:order': ['title'],
        title: { 'ui:widget': 'file', 'ui:field': 'Mine' },
        note: { 'ui:widget': 'color', 'ui:readonly': true },
        qty: { 'ui:disabled': true, 'ui:loomtiq': { widget: 'switch', display: 'count', visibleWhen: { pointer: '/title', op: 'eq', value: 'Open' } } },
        ship: { city: { 'ui:loomtiq': { visibleWhen: { all: [{ pointer: '/lines/0/sku', op: 'filled' }] }, filter: { column: 'id', fromPointer: '/lines/*/sku' } } } },
        vendor: { 'ui:loomtiq': { widget: 'dataset-lookup', source: 'other', valueColumn: 'id', labelColumn: 'name', visibleWhen: { any: [{ pointer: '/nope', op: 'empty' }] }, tagRules: [{ match: 'open', tone: 'green' }, { match: 'gone', tone: 'red' }] } },
        lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku', display: 'count' }] } } },
        'ui:notReal': true,
        'ui:FieldTemplate': {},
        'ui:layoutGrid': {},
        'ui:enableMarkdownInDescription': true,
        'ui:options': { enableMarkdownInHelp: true },
      },
    }, { widgets: ['MineWidget'], displays: ['custom'], fields: [], designer: false, virtualColumns: [] })
    expect(form.errors).toEqual(expect.arrayContaining([
      { level: 'error', code: 'DUPLICATE_ID', pointer: '#/ui:loomtiq/sections/1', message: 'Section id "main" is used more than once' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/missing', message: 'This note does not follow a field in the Data Schema' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/missing', message: 'This field is not in the Data Schema' },
      { level: 'error', code: 'DUPLICATE_FIELD', pointer: '/title', message: 'This field is placed more than once' },
      { level: 'error', code: 'UNSUPPORTED_KEYWORD', pointer: '/title', message: 'Widget "file" is not supported' },
      { level: 'error', code: 'INCOMPATIBLE_WIDGET', pointer: '/qty', message: 'Widget "switch" does not apply to this field' },
      { level: 'error', code: 'INCOMPATIBLE_DISPLAY', pointer: '/qty', message: 'Display "count" does not apply to this field' },
      { level: 'error', code: 'LOOKUP_MISMATCH', pointer: '/ship/city', message: 'Lookup settings differ between the Data Schema and the UI Schema' },
      { level: 'error', code: 'POINTER_SCOPE', pointer: '/lines/0/sku', message: 'This pointer must be a sibling or ancestor-level field' },
      { level: 'error', code: 'POINTER_SCOPE', pointer: '/lines/*/sku', message: 'This pointer must be a sibling or ancestor-level field' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/nope', message: 'This pointer is not in the Data Schema' },
      { level: 'error', code: 'LOOKUP_MISMATCH', pointer: '/vendor', message: 'Lookup settings differ between the Data Schema and the UI Schema' },
      { level: 'error', code: 'INCOMPATIBLE_DISPLAY', pointer: '/lines/*/sku', message: 'Display "count" does not apply to this field' },
    ]))
    expect(form.warnings).toEqual(expect.arrayContaining([
      { level: 'warning', code: 'ORDER_MISMATCH', pointer: '', message: 'ui:order does not match the section order' },
      { level: 'warning', code: 'UNKNOWN_UI_FIELD', pointer: '/title', message: 'Field "Mine" is not available' },
      { level: 'warning', code: 'READONLY_NOT_ENFORCED', pointer: '/note', message: 'Read-only here is not enforced by the Data Schema' },
      { level: 'warning', code: 'READONLY_NOT_ENFORCED', pointer: '/qty', message: 'Disabled here is not enforced by the Data Schema' },
      { level: 'warning', code: 'TAG_RULE_NO_MATCH', pointer: '/vendor', message: 'A colour rule matches no allowed value' },
      { level: 'warning', code: 'UNKNOWN_UI_KEY', pointer: '', message: 'Unknown UI key "ui:notReal" is kept' },
    ]))
    expect(form.findings).toEqual(expect.arrayContaining([
      { tier: 'C', pointer: '/title', keyword: 'ui:widget', message: 'Widget "file" is not supported' },
      { tier: 'B', pointer: '/note', keyword: 'ui:widget', message: 'Widget "color" is read-only in the designer' },
      { tier: 'B', pointer: '/title', keyword: 'ui:field', message: 'Field "Mine" is custom' },
      { tier: 'B', pointer: '', keyword: 'ui:FieldTemplate', message: 'Custom templates are kept and shown as plain fields' },
      { tier: 'B', pointer: '', keyword: 'ui:layoutGrid', message: 'ui:layoutGrid is ignored' },
    ]))
    expect(form.warnings.filter((warning) => warning.level === 'warning' && warning.code === 'MARKDOWN_IGNORED' && warning.message === 'Markdown is shown as plain text' && warning.pointer === '')).toHaveLength(2)
    expect(form.tier).toBe('C')
    const registered = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { title: { 'ui:field': 'Mine', 'ui:widget': 'TextWidget' }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])], purpose: 'edit' } },
    }, { fields: ['Mine'], designer: true })
    expect(registered.findings.filter((finding) => finding.keyword === 'ui:field')).toEqual([])
    expect(registered.errors.filter((error) => error.code === 'UNKNOWN_UI_FIELD')).toEqual([])
    const designing = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { title: { 'ui:widget': 'made-up' }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    }, { designer: true })
    expect(designing.errors).toContainEqual({ level: 'error', code: 'UNKNOWN_WIDGET', pointer: '/title', message: 'Widget "made-up" is not available' })
    const rendering = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { title: { 'ui:widget': 'made-up' }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    expect(rendering.warnings).toContainEqual({ level: 'warning', code: 'UNKNOWN_WIDGET', pointer: '/title', message: 'Widget "made-up" is not available' })
    expect(rendering.tier).toBe('A')
    const hidden = checkConsistency({
      dataSchema: objectSchema({ secret: { type: 'string' }, box: objectSchema({ name: { type: 'string' } }) }, ['secret']),
      uiSchema: { secret: { 'ui:widget': 'hidden' }, 'ui:loomtiq': { version: 1, sections: [section([])] } },
    })
    expect(hidden.warnings.filter((warning) => warning.code === 'UNPLACED_FIELD' || warning.code === 'UNPLACED_REQUIRED')).toEqual([
      { level: 'warning', code: 'UNPLACED_FIELD', pointer: '/box', message: 'A field is not on the form' },
    ])
    const required = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }, ['title']),
      uiSchema: { 'ui:loomtiq': { version: 1, sections: [section([])] } },
    })
    expect(required.warnings).toContainEqual({ level: 'warning', code: 'UNPLACED_REQUIRED', pointer: '/title', message: 'A required field is not on the form' })
    expect(checkConsistency({ dataSchema: objectSchema({ title: { type: 'string' } }), uiSchema: [] }).errors).toEqual([
      { level: 'error', code: 'SCHEMA', pointer: '', message: 'UI Schema must be an object' },
    ])
  })

  it('checks extensions, currency pointers, and grid layouts', () => {
    const money = checkConsistency({
      dataSchema: {
        ...objectSchema({
          amount: { type: 'string', 'x-loomtiq': { type: 'money', currency: 'USD' } },
          cost: { type: 'number', 'x-loomtiq': { type: 'money', currencyPointer: '/missing' } },
          qty: { type: ['number', 'null'], 'x-loomtiq': { type: 'money', currency: 'USD' } },
          both: { type: ['number', 'integer', 'null'], 'x-loomtiq': { type: 'money', currency: 'USD' } },
          mixed: { type: ['number', 'string'], 'x-loomtiq': { type: 'money', currency: 'USD' } },
          whole: { type: 'integer', 'x-loomtiq': { type: 'money', currency: 'EUR' } },
          rows: { type: 'array', items: { type: 'number', 'x-loomtiq': { type: 'money', currency: 'USD' } } },
          choice: { if: { type: 'object' }, then: { 'x-loomtiq': { currency: 'USD' } }, else: { 'x-loomtiq': { currency: 'EUR' } } },
        }),
        definitions: { price: { type: 'number', 'x-loomtiq': { type: 'money' } } },
        allOf: [{ 'x-loomtiq': { currency: 'USD' } }],
      },
    })
    expect(money.errors).toEqual(expect.arrayContaining([
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/missing', message: 'This pointer is not in the Data Schema' },
    ]))
    expect(money.errors.filter((error) => error.pointer === '/qty' || error.pointer === '/both' || error.pointer === '/whole')).toEqual([])
    expect(money.errors.some((error) => error.code === 'INVALID_EXTENSION')).toBe(false)
    const grid = {
      schemaVersion: 1,
      kind: 'grid',
      id: 'main',
      rowKey: '/missing',
      columns: [
        { id: 'title', pointer: '/title', display: 'count' },
        { id: 'title', pointer: '/title' },
        { id: 'pick', pointer: '$select' },
        { id: 'other', pointer: '$other' },
        { id: 'gone', pointer: '/gone' },
        { id: 'state', pointer: '/state', display: 'nope', tagRules: [{ match: 'open', tone: 'green' }, { match: 'gone', tone: 'red' }] },
      ],
      defaultSort: [{ pointer: '/sort', dir: 'asc' }],
      card: { title: 'title', subtitle: 'missing-card', fields: ['also-missing'] },
    }
    const layout = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' }, state: { type: 'string', enum: ['Open'] } }),
      gridLayout: grid,
    }, { virtualColumns: ['$extra'], designer: true })
    expect(layout.errors).toEqual(expect.arrayContaining([
      { level: 'error', code: 'DUPLICATE_ID', pointer: '#/columns/1/id', message: 'Column id "title" is used more than once' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/missing', message: 'This pointer is not in the Data Schema' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/sort', message: 'Sort does not use a column in this layout' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '#/card/subtitle', message: 'Card field "missing-card" is not a column id' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '#/card/fields/0', message: 'Card field "also-missing" is not a column id' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '$other', message: 'This virtual column is not registered' },
      { level: 'error', code: 'UNKNOWN_FIELD', pointer: '/gone', message: 'This column is not in the Data Schema' },
      { level: 'error', code: 'UNKNOWN_DISPLAY', pointer: '/state', message: 'Display "nope" is not available' },
      { level: 'error', code: 'INCOMPATIBLE_DISPLAY', pointer: '/title', message: 'Display "count" does not apply to this field' },
    ]))
    expect(layout.warnings).toContainEqual({ level: 'warning', code: 'TAG_RULE_NO_MATCH', pointer: '/state', message: 'A colour rule matches no allowed value' })
    const matched = checkConsistency({
      dataSchema: objectSchema({
        state: { type: 'string', enum: ['Open', 1, true] },
        vendor: {
          type: 'string',
          'x-loomtiq': {
            lookup: { source: 'vendors', valueColumn: 'id', filter: { column: 'c', fromPointer: '/state' }, allowFreeText: true },
          },
        },
        loose: { type: 'string', 'x-loomtiq': { lookup: { source: 1, valueColumn: 2, allowFreeText: 'yes' } } },
      }),
      uiSchema: {
        state: { 'ui:loomtiq': { tagRules: [{ match: 'open', tone: 'green' }, { match: 1, tone: 'blue' }, { match: true, tone: 'red' }, { match: false, tone: 'amber' }] } },
        vendor: { 'ui:loomtiq': { source: 'vendors', valueColumn: 'id', filter: { column: 'c', fromPointer: '/state' }, allowFreeText: true } },
        loose: { 'ui:loomtiq': { valueColumn: 'id' } },
      },
    })
    expect(matched.warnings.filter((warning) => warning.code === 'TAG_RULE_NO_MATCH')).toEqual([
      { level: 'warning', code: 'TAG_RULE_NO_MATCH', pointer: '/state', message: 'A colour rule matches no allowed value' },
    ])
    expect(matched.errors.filter((error) => error.code === 'LOOKUP_MISMATCH').map((error) => error.pointer)).toEqual(['/loose'])
    expect(layout.errors.filter((error) => error.pointer === '$select' || error.pointer === '$extra')).toEqual([])
    expect(checkConsistency({ dataSchema: objectSchema({}), gridLayout: [] }).errors).toContainEqual({
      level: 'error', code: 'INVALID_EXTENSION', pointer: '', message: 'Grid Layout must be an object',
    })
    expect(checkConsistency({ dataSchema: objectSchema({}), gridLayout: { schemaVersion: 2, kind: 'grid', id: 'main', columns: [] } }).errors).toContainEqual({
      level: 'error', code: 'UNSUPPORTED_VERSION', pointer: '', message: 'Grid Layout version 2 is not supported (this package supports version 1)',
    })
    const named = checkConsistency({
      dataSchema: objectSchema({}),
      gridLayouts: { side: { schemaVersion: 9 } },
    })
    expect(named.errors).toContainEqual({
      level: 'error', code: 'UNSUPPORTED_VERSION', pointer: '/side', message: 'Grid Layout version 9 is not supported (this package supports version 1)',
    })
    const invalid = checkConsistency({ dataSchema: objectSchema({}), gridLayout: { schemaVersion: 1, kind: 'nope', id: 'main', columns: [] } })
    expect(invalid.errors[0]).toMatchObject({ level: 'error', code: 'INVALID_EXTENSION', pointer: '' })
    expect(invalid.errors[0]?.message.length).toBeGreaterThan(0)
    expect(invalid.errors[0]?.message).not.toBe('Invalid Grid Layout')
  })
})

describe('mutation pins: validateSubmission', () => {
  const dataSchema = objectSchema({ title: { type: 'string', minLength: 2 } }, ['title'])
  const uiSchema = { 'ui:order': ['title'] }

  it('returns schema errors, lookup errors, and compile failures exactly', async () => {
    const missing = await validateSubmission({ dataSchema, uiSchema, record: { title: 'A' } })
    expect(missing).toEqual([
      { pointer: '/title', keyword: 'minLength', message: 'Must be at least 2 characters', params: { limit: 2 } },
    ])
    const lookupSchema = objectSchema({
      code: { type: 'string', 'x-loomtiq': { lookup: { source: 'vendors', valueColumn: 'id' } } },
    })
    const looked = await validateSubmission({
      dataSchema: lookupSchema,
      uiSchema: {},
      record: { code: 'missing' },
      resolver: { existing: async () => ({ found: new Set<string>(), denied: false }) },
    })
    expect(looked).toEqual([{ pointer: '/code', keyword: 'lookup', message: 'Not a valid choice', params: {} }])
    const compiled = await validateSubmission({ dataSchema: { $ref: '#' }, uiSchema: {}, record: {} })
    expect(compiled).toEqual([
      { pointer: '', keyword: 'schema', message: 'A $ref to the document root is not allowed', params: { code: 'ROOT_REF' } },
    ])
    const regExp = Object.assign(() => { throw new Error('reg-exp-boom') }, { code: 'boom' })
    expect(await validateSubmission({
      dataSchema: objectSchema({ title: { type: 'string', pattern: 'a' } }),
      uiSchema: {},
      record: { title: 'a' },
      regExp,
    })).toEqual([{ pointer: '', keyword: 'schema', message: 'reg-exp-boom', params: { code: 'SCHEMA' } }])
    expect(await validateSubmission({ dataSchema: lookupSchema, uiSchema: {}, record: { code: 'x' } })).toEqual([])
  })
})

describe('mutation pins: branches that must change the result', () => {
  it('uses registered widgets and displays, and a tier B finding by itself', () => {
    const registered = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: {
        title: { 'ui:widget': 'MineWidget', 'ui:loomtiq': { display: 'customDisplay' } },
        'ui:loomtiq': { version: 1, sections: [section(['/title'])] },
      },
    }, { widgets: ['MineWidget'], displays: ['customDisplay'] })
    const noise = (item: { code: string }) => item.code === 'UNKNOWN_WIDGET' || item.code === 'UNKNOWN_DISPLAY' || item.code === 'INCOMPATIBLE_DISPLAY'
    expect(registered.errors.filter(noise)).toEqual([])
    expect(registered.warnings.filter(noise)).toEqual([])
    expect(registered.tier).toBe('A')
    const tone = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }),
      uiSchema: { title: { 'ui:widget': 'color' }, 'ui:loomtiq': { version: 1, sections: [section(['/title'])] } },
    })
    expect(tone.tier).toBe('B')
    expect(tone.findings).toEqual([{ tier: 'B', pointer: '/title', keyword: 'ui:widget', message: 'Widget "color" is read-only in the designer' }])
    const sealed = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string', readOnly: true } }, ['title']),
      uiSchema: {
        title: { 'ui:readonly': true, 'ui:disabled': true },
        'ui:loomtiq': { version: 1, purpose: 'edit', sections: [section(['/title'])] },
      },
    })
    expect(sealed.warnings.filter((warning) => warning.code === 'READONLY_NOT_ENFORCED')).toEqual([])
    const child = checkConsistency({
      dataSchema: objectSchema({ box: objectSchema({ name: { type: 'string' } }) }),
      uiSchema: { 'ui:loomtiq': { version: 1, sections: [section(['/box'])] } },
    })
    expect(child.warnings.filter((warning) => warning.code === 'UNPLACED_FIELD')).toEqual([
      { level: 'warning', code: 'UNPLACED_FIELD', pointer: '/box/name', message: 'A field is not on the form' },
    ])
    const buried = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }, ['title']),
      uiSchema: { 'ui:loomtiq': { version: 1, nested: { 'ui:notReal': true }, sections: [section([])] } },
    })
    expect(buried.warnings.filter((warning) => warning.code === 'UNKNOWN_UI_KEY')).toEqual([])
    const nestedUi = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' }, lines: { type: 'array', items: { type: 'string' } } }),
      uiSchema: {
        title: { extra: { 'ui:notReal': true } },
        lines: { items: { 'ui:alsoReal': false } },
        'ui:loomtiq': { version: 1, sections: [section(['/title'])] },
      },
    })
    expect(nestedUi.warnings.filter((warning) => warning.code === 'UNKNOWN_UI_KEY')).toEqual([
      { level: 'warning', code: 'UNKNOWN_UI_KEY', pointer: '/title/extra', message: 'Unknown UI key "ui:notReal" is kept' },
      { level: 'warning', code: 'UNKNOWN_UI_KEY', pointer: '/lines/*', message: 'Unknown UI key "ui:alsoReal" is kept' },
    ])
    expect(buried.errors[0]).toMatchObject({
      level: 'error',
      code: 'INVALID_EXTENSION',
      pointer: '',
      message: expect.stringContaining('ui:loomtiq'),
    })
    expect(buried.errors[0]?.message).not.toMatch(/only allowed at the root/)
    const conditional = checkConsistency({
      dataSchema: objectSchema({ title: { type: 'string' } }, ['title']),
      uiSchema: {
        title: { 'ui:loomtiq': { visibleWhen: { pointer: '/title', op: 'filled' } } },
        'ui:loomtiq': { version: 1, sections: [section(['/title'])] },
      },
    })
    expect(conditional.errors).toContainEqual({
      level: 'error',
      code: 'CONDITIONAL_REQUIRED',
      pointer: '/title',
      message: 'A conditionally visible field cannot be unconditionally required',
    })
    const shared = {
      type: 'object',
      properties: {
        a: { $ref: '#/definitions/box' },
        b: { $ref: '#/definitions/box' },
      },
      definitions: { box: { type: 'object', properties: { name: { type: 'string' } } } },
    }
    expect(checkEdits({
      dataSchema: shared,
      uiSchema: {},
      after: { a: { name: 'A', extra: 1 }, b: { name: 'B', extra: 1 } },
    })).toEqual([
      { pointer: '/a/extra', keyword: 'notEditable', message: "This field can't be submitted", params: {} },
      { pointer: '/b/extra', keyword: 'notEditable', message: "This field can't be submitted", params: {} },
    ])
    for (const patch of [
      { source: 'vendors' },
      { valueColumn: 'id' },
      { filter: { column: 'c', fromPointer: '/title' } },
      { allowFreeText: true },
    ]) {
      const report = checkConsistency({
        dataSchema: objectSchema({ title: { type: 'string' } }),
        uiSchema: { title: { 'ui:loomtiq': patch } },
      })
      expect(report.errors.some((error) => error.code === 'LOOKUP_MISMATCH' && error.pointer === '/title')).toBe(true)
    }
  })
})
