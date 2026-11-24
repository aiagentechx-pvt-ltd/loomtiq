import { describe, expect, it } from 'vitest'
import { validateDefinition } from '../src/index.js'

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          version: { type: 'number' },
          batch_no: { type: 'string' },
        },
      },
    },
  },
}

function ui(lines: Record<string, unknown>) {
  return {
    'ui:loomtiq': { version: 1, sections: [{ id: 's', title: 'S', columns: 1, fields: ['/lines'] }] },
    lines: { 'ui:loomtiq': { lines, grid: { columns: [{ field: 'batch_no' }] } } },
  }
}

describe('line identity', () => {
  it('accepts optional line rowKey and rowVersion and rejects a pointer the schema does not declare', () => {
    const ok = validateDefinition({
      dataSchema,
      uiSchema: ui({ rowKey: '/id', rowVersion: '/version' }),
    })
    expect(ok.errors.filter((error) => error.code === 'UNKNOWN_FIELD' || error.code === 'INVALID_EXTENSION')).toEqual([])

    const keyOnly = validateDefinition({ dataSchema, uiSchema: ui({ rowKey: '/id' }) })
    expect(keyOnly.errors.filter((error) => error.pointer.includes('/lines'))).toEqual([])

    const missing = validateDefinition({
      dataSchema,
      uiSchema: ui({ rowKey: '/missing', rowVersion: '/version' }),
    })
    expect(missing.errors).toContainEqual(
      expect.objectContaining({
        code: 'UNKNOWN_FIELD',
        pointer: '/lines/*/missing',
        message: 'Line rowKey is not in the Data Schema',
      }),
    )

    const extra = validateDefinition({
      dataSchema,
      uiSchema: ui({ rowKey: '/id', extra: true }),
    })
    expect(extra.errors.some((error) => error.code === 'INVALID_EXTENSION')).toBe(true)
  })
})
