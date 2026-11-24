import { compileDataSchema } from '../src/index.js'
import { paritySets } from './support/parity-sets.ts'
import { describe, expect, it } from 'vitest'

function canon(errors: { pointer: string; keyword: string; message: string; params: Record<string, unknown> }[]) {
  return errors.map((error) => JSON.stringify(error)).sort()
}

const cases: [Record<string, unknown>, unknown][] = [
  [{ type: 'string', minLength: 2 }, 'a'],
  [{ type: 'string', minLength: 2 }, 'ab'],
  [{ type: 'string', maxLength: 2 }, 'abc'],
  [{ type: 'string', pattern: '^PO-[0-9]{5}$' }, 'PO-10482'],
  [{ type: 'string', pattern: '^PO-[0-9]{5}$' }, 'nope'],
  [{ type: 'string', format: 'date' }, '2026-10-28'],
  [{ type: 'string', format: 'date' }, '2026-02-31'],
  [{ type: 'string', format: 'email' }, 'ada@example.com'],
  [{ type: 'string', format: 'email' }, 'not-an-email'],
  [{ type: 'string', format: 'uuid' }, '123e4567-e89b-12d3-a456-426614174000'],
  [{ type: 'number', minimum: 0, maximum: 1 }, 0.5],
  [{ type: 'number', minimum: 1 }, 0],
  [{ type: 'number', maximum: 1 }, 2],
  [{ type: 'number', exclusiveMinimum: 0 }, 0],
  [{ type: 'number', exclusiveMaximum: 1 }, 1],
  [{ type: 'number', multipleOf: 0.01 }, 1.1],
  [{ type: 'number', multipleOf: 0.01 }, 1.111],
  [{ type: 'integer' }, 2],
  [{ type: 'integer' }, 2.5],
  [{ type: 'integer', minimum: 1 }, 0],
  [{ type: 'boolean' }, true],
  [{ type: 'boolean' }, 'yes'],
  [{ type: ['integer', 'null'] }, null],
  [{ type: ['integer', 'null'] }, 4],
  [{ type: ['integer', 'null'] }, 'no'],
  [{ enum: ['open', 'closed'] }, 'open'],
  [{ enum: ['open', 'closed'] }, 'other'],
  [{ const: 'courier' }, 'pickup'],
  [{ type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 1 } }, additionalProperties: false }, {}],
  [{ type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 1 } }, additionalProperties: false }, { name: '' }],
  [{ type: 'object', required: ['name'], properties: { name: { type: 'string' } }, additionalProperties: false }, { name: 'Alpha', extra: 1 }],
  [{ type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1, maxItems: 2 }, []],
  [{ type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1 }, [0]],
  [{ type: 'array', items: { type: 'string' }, uniqueItems: true }, ['a', 'a']],
  [{ type: 'array', items: { type: 'string' }, uniqueItems: true }, ['a', 'b']],
  [{ type: 'array', items: [{ const: 'a' }, { type: 'number' }], additionalItems: false, minItems: 2 }, ['b', 1]],
  [{ type: 'array', items: [{ const: 'a' }, { type: 'number' }], additionalItems: false, minItems: 2 }, ['a', 1, true]],
  [{ type: 'object', additionalProperties: { type: 'number' } }, { a: 1, b: 'no' }],
  [{ type: 'object', patternProperties: { '^x-': { type: 'number' } }, additionalProperties: false }, { 'x-1': 2, other: 1 }],
  [{ anyOf: [{ type: 'string' }, { type: 'number' }] }, true],
  [{ oneOf: [{ type: 'string', minLength: 2 }, { const: 'a' }] }, 'ab'],
  [{ oneOf: [{ type: 'string', minLength: 2 }, { const: 'a' }] }, true],
  [{ oneOf: [{ const: 'a' }, { const: 'b' }] }, 'a'],
  [{ not: { type: 'string' } }, 'a'],
  [{ not: { type: 'string' } }, 1],
  [{ type: 'object', properties: { kind: { type: 'string' }, to: { type: 'string' } }, additionalProperties: false, if: { properties: { kind: { const: 'go' } }, required: ['kind'] }, then: { required: ['to'] } }, { kind: 'go' }],
  [{ type: 'object', properties: { kind: { type: 'string' }, to: { type: 'string' } }, additionalProperties: false, if: { properties: { kind: { const: 'go' } }, required: ['kind'] }, then: { required: ['to'] } }, { kind: 'stop' }],
  [{ type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } }, dependencies: { a: ['b'] } }, { a: 'x' }],
  [{ type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } }, dependencies: { a: ['b'] } }, { a: 'x', b: 1 }],
  [{ $ref: '#/definitions/name', definitions: { name: { type: 'string', minLength: 2 } } }, 'a'],
  [{ type: 'array', contains: { const: 'a' } }, ['b']],
  [{ type: 'array', contains: { const: 'a' } }, ['a']],
  [{ type: 'object', minProperties: 1 }, {}],
  [{ type: 'object', maxProperties: 1 }, { a: 1, b: 2 }],
]

describe('interpreter engine', () => {
  it('agrees with Ajv on the keyword matrix and the parity fixtures', () => {
    for (const [schema, value] of cases) {
      const ajv = compileDataSchema(schema).validate(value)
      const interpreted = compileDataSchema(schema, { engine: 'interpreter' }).validate(value)
      expect(interpreted.length === 0, JSON.stringify({ schema, value, ajv, interpreted })).toBe(ajv.length === 0)
    }
    for (const set of paritySets()) {
      for (const row of set.records) {
        const ajv = compileDataSchema(set.dataSchema).validate(row.record)
        const interpreted = compileDataSchema(set.dataSchema, { engine: 'interpreter' }).validate(row.record)
        expect(canon(interpreted), `${set.name} ${JSON.stringify(row.record)}`).toEqual(canon(ajv))
      }
    }
  })

  it('uses the host regExp and does not share the Ajv cache', () => {
    let seen = ''
    const regExp = (pattern: string, flags: string) => {
      seen = pattern
      return new RegExp('^never$', flags)
    }
    const schema = { type: 'string', pattern: '^ok$' }
    const ajv = compileDataSchema(schema)
    const interpreted = compileDataSchema(schema, { engine: 'interpreter', regExp })
    expect(interpreted).not.toBe(ajv)
    expect(interpreted.validate('ok')).not.toEqual([])
    expect(seen).toBe('^ok$')
    expect(ajv.validate('ok')).toEqual([])
  })

  it('interpreter engine does not compile with the Function constructor', () => {
    let constructed = 0
    const original = globalThis.Function
    const wrapped = function (this: unknown, ...args: string[]) {
      constructed += 1
      return Reflect.construct(original, args, original)
    } as unknown as FunctionConstructor
    Object.setPrototypeOf(wrapped, original)
    ;(wrapped as { prototype: unknown }).prototype = original.prototype
    globalThis.Function = wrapped
    try {
      const ajv = compileDataSchema({ type: 'string', minLength: 9, title: 'ajv-function-probe' })
      expect(ajv.validate('abcdefghi')).toEqual([])
      expect(constructed).toBeGreaterThan(0)
      const before = constructed
      const validator = compileDataSchema(
        { type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 1 } }, title: 'interpreter-probe' },
        { engine: 'interpreter' },
      )
      expect(validator.validate({})).toEqual([expect.objectContaining({ keyword: 'required', pointer: '/name' })])
      expect(validator.validate({ name: 'Alpha' })).toEqual([])
      expect(constructed).toBe(before)
    } finally {
      globalThis.Function = original
    }
  })
})
