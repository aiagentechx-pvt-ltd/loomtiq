import fc from 'fast-check'
import validator from '@rjsf/validator-ajv8'
import { compileDataSchema, schemaMatches, validateRecord } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'

describe('fast-check conformance', () => {
  it('a string minLength agrees with rjsf', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 6 }), fc.string({ maxLength: 8 }), (minLength, text) => {
        const schema = { type: 'string', minLength }
        const lmtq = validateRecord(compileDataSchema(schema), text).length === 0
        const rjsf = validator.validateFormData(text, schema as never).errors.length === 0
        expect(lmtq).toBe(rjsf)
      }),
      { numRuns: 30 },
    )
  })

  it('schemaMatches agrees with itself on const values', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null)), (value) => {
        expect(schemaMatches({ const: value }, value)).toBe(true)
        if (typeof value === 'string') expect(schemaMatches({ const: value }, `${value}x`)).toBe(false)
      }),
    )
  })
})
