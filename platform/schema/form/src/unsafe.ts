import { joinPointer, UNSAFE_KEYS, type SchemaError } from '@loomtiq/schema-core'
import { isRecord, isUnsafeKey, readOwn } from './plain.js'

const UNSAFE = new Set<string>(UNSAFE_KEYS)

/** Unsafe keys from every source, so a top-level key blocks submit the same way a nested one does. */
export function blockingUnsafe(records: readonly unknown[]): SchemaError[] {
  const found: SchemaError[] = []
  const seen = new Set<string>()
  for (const record of records) {
    // Stryker disable next-line ConditionalExpression: unsafeErrors(undefined) is empty, so skipping it does not change the list
    if (record === undefined) continue
    for (const error of unsafeErrors(record)) {
      const key = `${error.pointer}\u0000${String(error.params.key)}`
      if (seen.has(key)) continue
      seen.add(key)
      found.push(error)
    }
  }
  return found
}

export function unsafeErrors(record: unknown): SchemaError[] {
  const errors: SchemaError[] = []
  const stack: { value: unknown; pointer: string }[] = [{ value: record, pointer: '' }]
  while (stack.length > 0) {
    const frame = stack.pop() as { value: unknown; pointer: string }
    if (Array.isArray(frame.value)) {
      frame.value.forEach((item, index) => {
        stack.push({ value: item, pointer: `${frame.pointer}/${index}` })
      })
      continue
    }
    if (!isRecord(frame.value)) continue
    for (const key of Object.keys(frame.value)) {
      // Stryker disable next-line LogicalOperator: both sides test the same key set
      if (UNSAFE.has(key) || isUnsafeKey(key)) {
        errors.push({
          pointer: joinPointer(frame.pointer, key),
          keyword: 'unsafeKey',
          message: 'This field name is not allowed',
          params: { key },
        })
      }
      stack.push({ value: readOwn(frame.value, key), pointer: joinPointer(frame.pointer, key) })
    }
  }
  return errors
}
