import { deepEqual, pathToPointer } from '@loomtiq/schema-core'
import type { SchemaError } from '@loomtiq/schema-core'
import { isRecord, readOwn } from './plain.js'
import { readPath } from './values.js'

/** A string or finite number. An empty string, object, or missing value is not a key. */
export function lineRowKey(row: unknown, pointer: string): string | null {
  const value = readPath(row, pointer)
  if (typeof value === 'string') return value === '' ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

export function duplicateLineKeys(rows: readonly unknown[], pointer: string): Set<string> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = lineRowKey(row, pointer)
    if (key === null) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const duplicates = new Set<string>()
  for (const [key, count] of counts) {
    if (count > 1) duplicates.add(key)
  }
  return duplicates
}

/** Field pointers changed in this row, relative to the row, sorted. */
export function changedPointers(before: unknown, after: unknown): string[] {
  const keys = new Set<string>()
  if (isRecord(before)) for (const key of Object.keys(before)) keys.add(key)
  if (isRecord(after)) for (const key of Object.keys(after)) keys.add(key)
  const changed: string[] = []
  for (const key of keys) {
    const left = isRecord(before) ? readOwn(before, key) : undefined
    const right = isRecord(after) ? readOwn(after, key) : undefined
    if (!deepEqual(left, right)) changed.push(pathToPointer([key]))
  }
  changed.sort()
  return changed
}

/**
 * Cell errors use the same absolute pointer as server errors.
 * A row-relative pointer such as `/batch_no` is resolved onto this row.
 */
/** Index of `rowKey` in the current rows. `-1` when that key is no longer present. */
export function lineSlot(rows: readonly unknown[], rowPointer: string, rowKey: string): number {
  for (let index = 0; index < rows.length; index += 1) {
    if (lineRowKey(rows[index], rowPointer) === rowKey) return index
  }
  return -1
}

export function lineCellErrors(errors: readonly SchemaError[], arrayPointer: string, index: number): SchemaError[] {
  const prefix = `${arrayPointer}/`
  return errors.map((error) => {
    if (error.pointer.startsWith(prefix)) return error
    if (error.pointer.startsWith('/')) return { ...error, pointer: `${arrayPointer}/${index}${error.pointer}` }
    return error
  })
}
