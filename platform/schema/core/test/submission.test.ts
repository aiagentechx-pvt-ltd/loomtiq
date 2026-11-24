import { describe, expect, it } from 'vitest'
import { validateSubmission } from '../src/index.js'

const dataSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: {
    id: { type: 'string', readOnly: true },
    title: { type: 'string', minLength: 1 },
    internal: { type: 'string' },
  },
}

const uiSchema = {
  'ui:order': ['id', 'title'],
  'ui:loomtiq': {
    version: 1,
    sections: [{ id: 'main', title: 'Main', columns: 1, fields: ['/id', '/title'] }],
  },
}

describe('validateSubmission', () => {
  it('refuses a submitted read-only value and an unplaced field', async () => {
    const errors = await validateSubmission({
      dataSchema,
      uiSchema,
      record: { id: 'generated', title: 'Hello', internal: 'secret' },
    })
    expect(errors).toEqual([
      expect.objectContaining({ pointer: '/id', keyword: 'readOnly', message: "This field can't be changed" }),
      expect.objectContaining({ pointer: '/internal', keyword: 'notEditable' }),
    ])
  })

  it('allows a read-only value that equals the schema default', async () => {
    const schema = structuredClone(dataSchema) as { properties: { id: { default?: string } } }
    schema.properties.id.default = 'generated'
    const errors = await validateSubmission({
      dataSchema: schema,
      uiSchema,
      record: { id: 'generated', title: 'Hello' },
    })
    expect(errors).toEqual([])
  })

  it('refuses a read-only value that differs from the default', async () => {
    const schema = structuredClone(dataSchema) as { properties: { id: { default?: string } } }
    schema.properties.id.default = 'generated'
    const errors = await validateSubmission({
      dataSchema: schema,
      uiSchema,
      record: { id: 'other', title: 'Hello' },
    })
    expect(errors.map((error) => error.pointer)).toContain('/id')
  })
})
