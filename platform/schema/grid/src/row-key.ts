import { getByPointer } from '@loomtiq/schema-core'

const SHOWN = 8

/**
 * Every row needs its own non-empty rowKey. Index fallbacks collide when a
 * row is inserted, and an empty key collides with the next empty key (S-1).
 */
export function rowKeyErrors(rowKey: string | undefined, rows: readonly Record<string, unknown>[]): string[] {
  if (!rowKey) return ['A rowKey is required']
  const seen = new Set<string>()
  const messages: string[] = []
  rows.forEach((row, index) => {
    const hit = getByPointer(row, rowKey)
    const id = rowKeyId(hit.found ? hit.value : undefined)
    if (id === null) {
      messages.push(`Row ${index + 1} has no value for rowKey ${rowKey}`)
      return
    }
    if (seen.has(id)) messages.push(`Duplicate row key "${id}"`)
    else seen.add(id)
  })
  if (messages.length <= SHOWN) return messages
  return [...messages.slice(0, SHOWN), `${messages.length - SHOWN} more row key errors`]
}

export function readRowId(rowKey: string, row: Record<string, unknown>): string {
  const hit = getByPointer(row, rowKey)
  return rowKeyId(hit.found ? hit.value : undefined) ?? ''
}

function rowKeyId(value: unknown): string | null {
  if (typeof value === 'string') return value === '' ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}
