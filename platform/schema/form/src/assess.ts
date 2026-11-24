import { LIMITS, type SchemaError } from '@loomtiq/schema-core'

export function limitError(message: string, limit?: number): SchemaError {
  return { pointer: '', keyword: 'limit', message, params: limit === undefined ? {} : { limit } }
}

/** Byte length of the JSON text. This is the size check; it is not the later walk. */
export function measureRecord(record: unknown): { ok: true; bytes: number } | { ok: false; error: SchemaError } {
  try {
    const text = JSON.stringify(record)
    if (typeof text !== 'string') return { ok: false, error: limitError('Record is not serialisable JSON') }
    return { ok: true, bytes: new TextEncoder().encode(text).length }
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, error: limitError('Record is nested too deeply', LIMITS.maxRecordDepth) }
    return { ok: false, error: limitError('Record is not serialisable JSON') }
  }
}

/**
 * S-7. Size is decided before `walk` runs. Callers put every deep copy and
 * key scan inside `walk`.
 */
export function gateRecord<T>(record: unknown, maxBytes: number, walk: () => T): { errors: SchemaError[]; value?: T } {
  const measured = measureRecord(record)
  if (!measured.ok) return { errors: [measured.error] }
  if (measured.bytes > maxBytes) return { errors: [limitError('Record is too large', maxBytes)] }
  return { errors: [], value: walk() }
}
