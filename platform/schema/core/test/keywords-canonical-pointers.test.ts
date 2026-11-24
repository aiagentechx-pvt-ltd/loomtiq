import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  canonicalJson,
  clearFormats,
  compileDataSchema,
  contentHash,
  defaultMessage,
  getByPointer,
  pathToPointer,
  pointerToPath,
  registerFormat,
  validateRecord,
} from '../src/index.js'
import { DEFAULT_MESSAGE_KEYWORDS } from '../src/messages.js'

describe('keywords, canonical JSON, and pointers', () => {
  it('maps every supported keyword to a message that does not name it, except required', () => {
    for (const keyword of DEFAULT_MESSAGE_KEYWORDS) {
      const message = defaultMessage(keyword, { limit: 2, format: 'email', type: 'string', missingProperty: 'name' })
      expect(message.length).toBeGreaterThan(0)
      if (keyword !== 'required') expect(message.toLowerCase()).not.toContain(keyword.toLowerCase())
    }
    expect(defaultMessage('required', {})).toBe('Required')
  })

  it('maps each keyword from a failing record', () => {
    const cases: [unknown, unknown, string][] = [
      [{ type: 'string' }, 1, 'type'],
      [{ type: 'object', required: ['name'], properties: { name: { type: 'string' } } }, {}, 'required'],
      [{ type: 'string', minLength: 2 }, 'a', 'minLength'],
      [{ type: 'string', maxLength: 1 }, 'ab', 'maxLength'],
      [{ type: 'string', pattern: '^[A-Z]+$' }, 'ab', 'pattern'],
      [{ type: 'string', format: 'email' }, 'not-an-email', 'format'],
      [{ type: 'number', minimum: 2 }, 1, 'minimum'],
      [{ type: 'number', maximum: 2 }, 3, 'maximum'],
      [{ type: 'number', exclusiveMinimum: 2 }, 2, 'exclusiveMinimum'],
      [{ type: 'number', exclusiveMaximum: 2 }, 2, 'exclusiveMaximum'],
      [{ type: 'number', multipleOf: 0.01 }, 0.001, 'multipleOf'],
      [{ type: 'array', minItems: 1, items: { type: 'string' } }, [], 'minItems'],
      [{ type: 'array', maxItems: 1, items: { type: 'string' } }, ['a', 'b'], 'maxItems'],
      [{ type: 'array', uniqueItems: true, items: { type: 'string' } }, ['a', 'a'], 'uniqueItems'],
      [{ type: 'string', enum: ['a'] }, 'b', 'enum'],
      [{ type: 'string', const: 'a' }, 'b', 'const'],
      [
        { type: 'object', additionalProperties: false, properties: { a: { type: 'string' } } },
        { b: 1 },
        'additionalProperties',
      ],
      [
        { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, dependencies: { a: ['b'] } },
        { a: 'x' },
        'dependencies',
      ],
    ]
    for (const [schema, value, keyword] of cases) {
      const errors = validateRecord(compileDataSchema(schema), value)
      expect(errors.map((error) => error.keyword)).toContain(keyword)
    }
  })

  it('does not mutate the record', () => {
    const schema = { type: 'object', properties: { n: { type: 'number' } }, additionalProperties: false }
    const record = Object.freeze({ n: '1' })
    expect(() => validateRecord(compileDataSchema(schema), record)).not.toThrow()
    expect(record).toEqual({ n: '1' })
  })

  it('uses a registered format and rejects an unknown one', () => {
    clearFormats()
    expect(() => compileDataSchema({ type: 'string', format: 'phone' })).toThrow(/phone/)
    registerFormat('phone', /^\d{4}$/)
    const validator = compileDataSchema({ type: 'string', format: 'phone' })
    expect(validateRecord(validator, '1234')).toEqual([])
    expect(validateRecord(validator, 'abcd').map((error) => error.keyword)).toContain('format')
    clearFormats()
  })

  it('hashes canonical JSON independently of key order and keeps unknown keys', () => {
    expect(canonicalJson({ b: 1, a: { d: true, c: [1, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[1,{"y":2,"z":1}],"d":true},"b":1}',
    )
    expect(contentHash({ b: 1, a: 2 })).toBe(contentHash({ a: 2, b: 1 }))
    expect(contentHash({ a: 1 })).toBe(createHash('sha256').update(canonicalJson({ a: 1 })).digest('hex'))
    expect(canonicalJson({ 'ui:madeUp': true, z: 1 })).toContain('ui:madeUp')
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/non-finite/)
    expect(contentHash('')).toBe(createHash('sha256').update('""').digest('hex'))
  })

  it('round-trips JSON pointers without reading the prototype', () => {
    expect(pathToPointer(['a', 'b/c', 'd~e'])).toBe('/a/b~1c/d~0e')
    expect(pointerToPath('/a/b~1c/d~0e')).toEqual(['a', 'b/c', 'd~e'])
    expect(pathToPointer([])).toBe('')
    const value = { a: [{ 'b/c': 1 }] }
    expect(getByPointer(value, '/a/0/b~1c')).toEqual({ found: true, value: 1 })
    expect(getByPointer(value, '/constructor').found).toBe(false)
    expect(getByPointer(value, '/toString').found).toBe(false)
    expect(getByPointer(value, '/a/01').found).toBe(false)
  })
})
