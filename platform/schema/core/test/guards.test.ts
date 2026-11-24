import { describe, expect, it } from 'vitest'
import { checkConsistency, checkEdits, compileDataSchema, validateDefinition, validateRecord, validateSubmission } from '../src/index.js'
import { recordGuards } from '../src/guards.js'
import { LIMITS } from '../src/limits.js'

function unsafeRecord(): Record<string, unknown> {
  const record = Object.create(null) as Record<string, unknown>
  record.__proto__ = { polluted: true }
  return record
}

/**
 * Each test below fails when its one guard is removed and the others stay.
 */
describe('isolated guards', () => {
  it('recordGuards rejects an unsafe key (guards.ts)', () => {
    const errors = recordGuards(unsafeRecord(), LIMITS.maxRecordBytes)
    expect(errors).toEqual([
      expect.objectContaining({ pointer: '/__proto__', keyword: 'unsafeKey', params: { key: '__proto__' } }),
    ])
  })

  it('checkEdits rejects an unsafe key even when the schema would allow the key (edits.ts)', () => {
    const schema = { type: 'object' }
    const errors = checkEdits({ dataSchema: schema, uiSchema: {}, after: unsafeRecord() })
    expect(errors.filter((error) => error.keyword === 'unsafeKey')).toEqual([
      expect.objectContaining({ pointer: '/__proto__', keyword: 'unsafeKey' }),
    ])
  })

  it('validateSubmission returns the size error before read-only checks (submission.ts)', async () => {
    const dataSchema = {
      type: 'object',
      properties: { id: { type: 'string', readOnly: true }, note: { type: 'string' } },
    }
    const uiSchema = {
      'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/id', '/note'] }] },
    }
    const errors = await validateSubmission({
      dataSchema,
      uiSchema,
      record: { id: 'set', note: 'x'.repeat(LIMITS.maxRecordBytes) },
    })
    expect(errors.map((error) => error.keyword)).toEqual(['limit'])
    expect(errors[0]?.message).toMatch(/too large/)
  })

  it('rejects a schema whose properties exceed 500 only in total (inspect.ts)', () => {
    const properties = (prefix: string) => {
      const fields: Record<string, unknown> = {}
      for (let index = 0; index < 200; index++) fields[`${prefix}${index}`] = { type: 'string' }
      return fields
    }
    const dataSchema = {
      type: 'object',
      properties: {
        a: { type: 'object', properties: properties('a') },
        b: { type: 'object', properties: properties('b') },
        c: { type: 'object', properties: properties('c') },
      },
    }
    const messages = validateDefinition({ dataSchema, uiSchema: {} }).errors.map((error) => error.message)
    expect(messages.some((message) => message.includes('500'))).toBe(true)
    expect(messages.some((message) => message.includes('200'))).toBe(false)
  })

  it('rejects a record over the size limit from validateRecord', () => {
    const validator = compileDataSchema({ type: 'object', properties: { note: { type: 'string' } } })
    const errors = validateRecord(validator, { note: 'x'.repeat(LIMITS.maxRecordBytes) })
    expect(errors).toEqual([expect.objectContaining({ keyword: 'limit', message: 'Record is too large' })])
  })

  it('rejects an array over 1000 rows', () => {
    const validator = compileDataSchema({
      type: 'object',
      properties: { rows: { type: 'array', items: { type: 'string' } } },
    })
    const errors = validateRecord(validator, { rows: Array.from({ length: 1001 }, () => 'a') })
    expect(errors).toEqual([expect.objectContaining({ keyword: 'limit', pointer: '/rows', params: { limit: 1000 } })])
  })

  it('rejects 201 properties in one object, 501 enum values, depth 6, and a long pattern', () => {
    const tooWide: Record<string, unknown> = {}
    for (let index = 0; index < 201; index++) tooWide[`f${index}`] = { type: 'string' }
    expect(
      validateDefinition({ dataSchema: { type: 'object', properties: tooWide }, uiSchema: {} }).errors.map((error) => error.message).join(' '),
    ).toMatch(/200/)

    expect(
      validateDefinition({
        dataSchema: { type: 'string', enum: Array.from({ length: 501 }, (_, index) => `v${index}`) },
        uiSchema: {},
      }).errors.map((error) => error.message).join(' '),
    ).toMatch(/500/)

    let nested: Record<string, unknown> = { type: 'string' }
    for (let index = 0; index < 6; index++) nested = { type: 'object', properties: { child: nested } }
    expect(validateDefinition({ dataSchema: nested, uiSchema: {} }).errors.map((error) => error.message).join(' ')).toMatch(/nested/)

    expect(
      validateDefinition({ dataSchema: { type: 'string', pattern: 'a'.repeat(301) }, uiSchema: {} }).errors.map((error) => error.code),
    ).toContain('LIMIT')
  })

  it('rejects property names that start with $', () => {
    expect(
      validateDefinition({ dataSchema: { type: 'object', properties: { $age: { type: 'number' } } }, uiSchema: {} }).errors.map(
        (error) => error.code,
      ),
    ).toContain('RESERVED_NAME')
  })

  it('rejects a record and a schema that are not serialisable JSON', () => {
    expect(recordGuards({ n: 1n }, LIMITS.maxRecordBytes)).toEqual([
      expect.objectContaining({ keyword: 'limit', message: 'Record is not serialisable JSON' }),
    ])
    expect(validateDefinition({ dataSchema: { type: 'object', default: 1n }, uiSchema: {} }).errors.map((error) => error.message).join(' ')).toMatch(
      /not serialisable/,
    )
  })

  it('rejects a schema over the serialised size limit', () => {
    const dataSchema = { type: 'object', description: 'x'.repeat(LIMITS.maxSchemaBytes) }
    const messages = validateDefinition({ dataSchema, uiSchema: {} }).errors.map((error) => error.message)
    expect(messages.some((message) => message.includes('byte limit'))).toBe(true)
    expect(() => compileDataSchema(dataSchema)).toThrow(/byte limit/)
  })

  it('rejects a record nested past the depth limit from validateRecord and checkEdits', () => {
    let deep: unknown = { leaf: true }
    for (let index = 0; index < 40; index++) deep = { child: deep }
    const schema = { type: 'object' }
    expect(validateRecord(compileDataSchema(schema), deep)).toEqual([
      expect.objectContaining({ keyword: 'limit', message: 'Record is nested too deeply' }),
    ])
    expect(checkEdits({ dataSchema: schema, uiSchema: {}, after: deep })).toEqual([
      expect.objectContaining({ keyword: 'limit', message: 'Record is nested too deeply' }),
    ])
  })

  it('rejects an unsafe key on gridLayout itself', () => {
    const gridLayout = Object.create(null) as Record<string, unknown>
    gridLayout.schemaVersion = 1
    gridLayout.kind = 'grid'
    gridLayout.id = 'g'
    gridLayout.columns = [{ id: 'name', pointer: '/name', label: 'Name' }]
    Reflect.set(gridLayout, 'constructor', { extra: true })
    const report = checkConsistency({
      dataSchema: { type: 'object', properties: { name: { type: 'string' } } },
      gridLayout,
    })
    expect(report.errors.filter((error) => error.code === 'UNSAFE_KEY')).toEqual([
      expect.objectContaining({ code: 'UNSAFE_KEY', pointer: '/constructor' }),
    ])
  })

  it('still runs record guards when a caller passes guards false to validate', () => {
    const validator = compileDataSchema({ type: 'object' })
    const sneaky = validator.validate as (record: unknown, options?: { guards?: boolean }) => ReturnType<typeof validator.validate>
    expect(sneaky(unsafeRecord(), { guards: false }).some((error) => error.keyword === 'unsafeKey')).toBe(true)
  })

  it('rejects a label, help text, and placeholder over their limits', () => {
    const report = checkConsistency({
      dataSchema: {
        type: 'object',
        properties: { name: { type: 'string', title: 't'.repeat(LIMITS.maxLabelLength + 1) } },
      },
      uiSchema: {
        name: {
          'ui:help': 'h'.repeat(LIMITS.maxHelpLength + 1),
          'ui:placeholder': 'p'.repeat(LIMITS.maxPlaceholderLength + 1),
        },
      },
    })
    const messages = report.errors.map((error) => error.message).join(' ')
    expect(messages).toMatch(new RegExp(String(LIMITS.maxLabelLength)))
    expect(messages).toMatch(new RegExp(String(LIMITS.maxHelpLength)))
    expect(messages).toMatch(new RegExp(String(LIMITS.maxPlaceholderLength)))
  })

  it('rejects unsafe keys in a Data Schema', () => {
    const schema = {
      type: 'object',
      properties: { ['__proto__']: { type: 'string' }, constructor: { type: 'string' }, prototype: { type: 'string' } },
    }
    expect(validateDefinition({ dataSchema: schema, uiSchema: {} }).errors.filter((error) => error.code === 'UNSAFE_KEY')).toHaveLength(3)
    expect(() => compileDataSchema(schema)).toThrow(/not allowed/)
  })
})
