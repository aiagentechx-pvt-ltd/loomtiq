import { describe, expect, it } from 'vitest'
import { checkConsistency, checkEdits, validateSubmission } from '../src/index.js'

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tags: { type: 'array', items: { type: 'string', readOnly: true } },
    title: { type: 'string', readOnly: true },
  },
  required: ['title'],
}

describe('read-only array items', () => {
  it('rejects a changed read-only primitive array item', async () => {
    const input = {
      dataSchema,
      uiSchema: {},
      before: { tags: ['t1'], title: 'keep' },
      after: { tags: ['X'], title: 'keep' },
    }
    const edits = checkEdits(input)
    expect(edits.map((error) => error.pointer)).toContain('/tags/0')
    expect(edits[0]?.keyword).toBe('readOnly')
    const submitted = await validateSubmission({ dataSchema, uiSchema: {}, record: { tags: ['X'] } })
    expect(submitted.some((error) => error.pointer === '/tags/0' && error.keyword === 'readOnly')).toBe(true)
  })

  it('requires a default when a submit form has a required read-only field', () => {
    const result = checkConsistency({
      dataSchema,
      uiSchema: { 'ui:loomtiq': { version: 1, purpose: 'submit' } },
    })
    expect(result.errors.some((error) => error.code === 'READONLY_REQUIRED' && error.pointer === '/title')).toBe(true)
  })
})
