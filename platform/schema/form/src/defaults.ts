import {
  collectFields,
  deepEqual,
  getByPointer,
  type SchemaError,
} from '@loomtiq/schema-core'
import { isRecord, isUnsafeKey, jsonType, plainCopy, readOwn } from './plain.js'
import { deletePath } from './values.js'

export function schemaDefaults(schema: unknown, depth = 0): unknown {
  if (!isRecord(schema) || depth > 8) return undefined
  if (Object.hasOwn(schema, 'default')) return plainCopy(schema.default)
  if (Object.hasOwn(schema, 'const')) return plainCopy(schema.const)
  const type = jsonType(schema)
  if (type === 'object' && isRecord(schema.properties)) {
    const out = Object.create(null) as Record<string, unknown>
    let any = false
    for (const key of Object.keys(schema.properties)) {
      const child = schemaDefaults(readOwn(schema.properties, key), depth + 1)
      if (child === undefined) continue
      Object.defineProperty(out, key, { value: child, enumerable: true, writable: true, configurable: true })
      any = true
    }
    return any ? out : undefined
  }
  if (type === 'array' && typeof schema.minItems === 'number' && schema.minItems > 0) {
    const item = schemaDefaults(schema.items, depth + 1)
    const row = item === undefined ? Object.create(null) : item
    return Array.from({ length: schema.minItems }, () => plainCopy(row))
  }
  return undefined
}

export interface DraftSplit {
  values: Record<string, unknown>
  aside: Record<string, unknown>
  unplaced: string[]
}

export function splitDraft(dataSchema: unknown, draft: unknown): DraftSplit {
  const aside = Object.create(null) as Record<string, unknown>
  const unplaced: string[] = []
  if (!isRecord(draft)) return { values: {}, aside, unplaced: ['(draft is not an object)'] }
  const known = new Set(
    collectFields(dataSchema)
      .filter((field) => !field.pointer.slice(1).includes('/'))
      .map((field) => field.name),
  )
  const values: Record<string, unknown> = {}
  for (const key of Object.keys(draft)) {
    const child = readOwn(draft, key)
    if (known.has(key)) values[key] = plainCopy(child)
    else {
      if (!isUnsafeKey(key)) unplaced.push(key)
      Object.defineProperty(aside, key, { value: plainCopy(child), enumerable: true, writable: true, configurable: true })
    }
  }
  return { values, aside, unplaced }
}

/** Drop a read-only value only when it equals the schema default and the field is not required. */
export function omitOptionalReadOnly(dataSchema: unknown, record: unknown): unknown {
  const copy = plainCopy(record)
  for (const field of collectFields(dataSchema)) {
    if (field.schema.readOnly !== true || field.required) continue
    const hit = getByPointer(copy, field.pointer)
    if (!hit.found || !deepEqual(hit.value, field.schema.default)) continue
    deletePath(copy, field.pointer)
  }
  return copy
}

export function problemList(error: unknown): SchemaError[] | undefined {
  if (Array.isArray(error) && error.every(isSchemaError)) return error
  if (isRecord(error) && Array.isArray(error.errors) && error.errors.every(isSchemaError)) return error.errors
  return undefined
}

function isSchemaError(value: unknown): value is SchemaError {
  return isRecord(value) && typeof value.pointer === 'string' && typeof value.keyword === 'string' && typeof value.message === 'string'
}
