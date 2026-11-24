import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { checkEdits, pathToPointer, getByPointer, validateSubmission } from '../src/index.js'
import { LIMITS, UNSAFE_KEYS } from '../src/limits.js'
import { recordGuards } from '../src/guards.js'
import { findUnsafeKeys } from '../src/unsafe.js'

const UNSAFE = ['__proto__', 'constructor', 'prototype'] as const

function withUnsafeKey(key: string, depth: number): Record<string, unknown> {
  let node: Record<string, unknown> = Object.create(null)
  Object.defineProperty(node, key, { value: 'x', enumerable: true, writable: true, configurable: true })
  for (let level = 0; level < depth; level += 1) {
    const parent: Record<string, unknown> = Object.create(null)
    Object.defineProperty(parent, 'child', { value: node, enumerable: true, writable: true, configurable: true })
    node = parent
  }
  return node
}

function nest(depth: number): unknown {
  let value: unknown = 'leaf'
  for (let level = 0; level < depth; level += 1) value = { child: value }
  return value
}

describe('hostile properties', () => {
  it('finds __proto__, constructor, and prototype at any depth', () => {
    fc.assert(
      fc.property(fc.constantFrom(...UNSAFE), fc.integer({ min: 0, max: 8 }), (key, depth) => {
        const hits = findUnsafeKeys(withUnsafeKey(key, depth))
        expect(hits.some((hit) => hit.key === key)).toBe(true)
        const guarded = recordGuards(withUnsafeKey(key, depth), LIMITS.maxRecordBytes)
        expect(guarded.some((error) => error.keyword === 'unsafeKey')).toBe(true)
      }),
    )
    expect(UNSAFE_KEYS).toEqual(expect.arrayContaining([...UNSAFE]))
  })

  it('rejects a deep object and a large string before any later walk', () => {
    fc.assert(
      fc.property(fc.integer({ min: LIMITS.maxRecordDepth + 1, max: LIMITS.maxRecordDepth + 12 }), (depth) => {
        const errors = recordGuards(nest(depth), LIMITS.maxRecordBytes)
        expect(errors[0]?.message).toMatch(/too deeply|too large/)
        expect(errors).toHaveLength(1)
      }),
    )
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2000 }), (extra) => {
        const errors = recordGuards({ title: 'x'.repeat(LIMITS.maxRecordBytes + extra) }, LIMITS.maxRecordBytes)
        expect(errors).toHaveLength(1)
        expect(errors[0]?.message).toMatch(/too large/)
      }),
      { numRuns: 5 },
    )
  })

  it('keeps odd property names as one field through a pointer and a submission', async () => {
    const alphabet = 'ab01.-[]/~'.split('')
    const name = fc.string({ unit: fc.constantFrom(...alphabet), minLength: 1, maxLength: 10 }).filter((value) => !UNSAFE.includes(value as (typeof UNSAFE)[number]))
    await fc.assert(
      fc.asyncProperty(name, async (property) => {
        const record = Object.create(null) as Record<string, unknown>
        Object.defineProperty(record, property, { value: 'ok', enumerable: true, writable: true, configurable: true })
        const pointer = pathToPointer([property])
        expect(getByPointer(record, pointer)).toEqual({ found: true, value: 'ok' })
        const dataSchema = {
          type: 'object',
          additionalProperties: false,
          properties: { [property]: { type: 'string' } },
        }
        const errors = await validateSubmission({ dataSchema, uiSchema: {}, record })
        expect(errors.filter((error) => error.keyword === 'notEditable')).toEqual([])
      }),
      { numRuns: 20 },
    )
  })

  it('rejects a tampered read-only value, including a primitive array item', () => {
    const text = fc.string({ minLength: 1, maxLength: 12 }).filter((value) => value !== 'keep')
    fc.assert(
      fc.property(text, (tampered) => {
        const dataSchema = {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', readOnly: true },
            tags: { type: 'array', items: { type: 'string', readOnly: true } },
          },
        }
        const before = { title: 'keep', tags: ['keep'] }
        const after = { title: tampered, tags: [tampered] }
        const edits = checkEdits({ dataSchema, uiSchema: {}, before, after })
        expect(edits.some((error) => error.keyword === 'readOnly' && error.pointer === '/title')).toBe(true)
        expect(edits.some((error) => error.keyword === 'readOnly' && error.pointer === '/tags/0')).toBe(true)
      }),
    )
  })
})
