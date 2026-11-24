import validator from '@rjsf/validator-ajv8'
import { checkEdits, compileDataSchema, validateRecord, validateSubmission, type SchemaError } from '@loomtiq/schema-core'
import { describe, expect, it } from 'vitest'
import { browserErrors } from '@loomtiq/schema-form'
import { paritySets, type ParityRecord, type ParitySet } from '../../core/test/support/parity-sets.js'

async function nodeErrors(set: ParitySet, row: ParityRecord): Promise<SchemaError[]> {
  if (row.mode === 'edit') {
    const edits = checkEdits({ dataSchema: set.dataSchema, uiSchema: set.uiSchema, before: row.before, after: row.record })
    if (edits.length > 0) return edits
    return validateRecord(compileDataSchema(set.dataSchema), row.record)
  }
  return await validateSubmission({ dataSchema: set.dataSchema, uiSchema: set.uiSchema, record: row.record })
}

describe('node and form errors', () => {
  const sets = paritySets()

  it('covers the schema fixtures and a nullable union', () => {
    expect(sets.map((set) => set.name)).toEqual([
      'required name',
      'read only edit',
      'purchase order',
      'invoice',
      'settings',
      'lookup',
      'nullable union',
      'read only tamper',
      'line item row',
    ])
    const nullable = sets.find((set) => set.name === 'nullable union')
    expect(nullable?.records.map((row) => (row.record as { age: unknown }).age)).toEqual([null, 4, 'no'])
  })

  it('matches the shared expected errors in Node', async () => {
    expect(sets.length).toBeGreaterThan(0)
    for (const set of sets) {
      expect(set.records.length, set.name).toBeGreaterThan(0)
      for (const row of set.records) {
        const node = await nodeErrors(set, row)
        const browser = await browserErrors({
          dataSchema: set.dataSchema,
          uiSchema: set.uiSchema,
          record: row.record,
          mode: row.mode,
          before: row.before,
        })
        expect(node, set.name).toEqual(row.errors)
        // The same browserErrors call in Chromium is packages/conformance/e2e/export.spec.ts.
        expect(browser, set.name).toEqual(node)
        const rjsf = validator.validateFormData(row.record as never, set.dataSchema as never)
        expect(rjsf.errors.length === 0, set.name).toBe(row.rjsfValid)
      }
    }
  })
})
