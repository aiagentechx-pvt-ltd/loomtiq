import { decimalSpecOf } from '@loomtiq/schema-core'
import { isRecord, readOwn } from './tree.js'

/** Edit-purpose preview record. Uses `default`, `examples`, or `enum` before a typed sample. */
export function sampleRecord(schema: unknown): Record<string, unknown> {
  if (!isRecord(schema) || !isRecord(schema.properties)) return {}
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(schema.properties)) {
    const child = readOwn(schema.properties, key)
    if (!isRecord(child)) continue
    const value = sampleValue(child)
    if (value !== undefined) out[key] = value
  }
  return out
}

function sampleValue(schema: Record<string, unknown>): unknown {
  if (Object.hasOwn(schema, 'default')) return schema.default
  if (Array.isArray(schema.examples) && schema.examples.length > 0) return schema.examples[0]
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]
  const decimal = decimalSpecOf(schema)
  if (decimal) return decimal.scale === 0 ? '1' : `0.${'0'.repeat(decimal.scale - 1)}1`
  const type = Array.isArray(schema.type) ? schema.type.find((item) => item !== 'null') : schema.type
  if (type === 'string') {
    if (schema.format === 'date') return '2026-01-15'
    if (schema.format === 'date-time') return '2026-01-15T00:00:00.000Z'
    if (schema.format === 'email') return 'person@example.com'
    if (schema.format === 'uri') return 'https://example.com'
    return 'sample'
  }
  if (type === 'number' || type === 'integer') {
    if (typeof schema.minimum === 'number') return schema.minimum
    if (typeof schema.multipleOf === 'number') return schema.multipleOf
    return type === 'integer' ? 1 : 1
  }
  if (type === 'boolean') return false
  if (type === 'array' && isRecord(schema.items)) {
    const item = sampleValue(schema.items)
    return item === undefined ? [] : [item]
  }
  if (type === 'object') return sampleRecord(schema)
  return undefined
}
