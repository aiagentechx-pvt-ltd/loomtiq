import { isPlainObject } from './json.js'
import { LIMITS } from './limits.js'
import { joinPointer } from './pointer.js'
import { errorOf, type SchemaError } from './problem.js'
import { findUnsafeKeys } from './unsafe.js'
import { utf8Length } from './utf8.js'

/** Iterative record-depth check. Callers measure size before walking. */
export function nestedTooDeep(value: unknown, maxDepth: number = LIMITS.maxRecordDepth): boolean {
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 1 }]
  while (stack.length > 0) {
    const frame = stack.pop() as { value: unknown; depth: number }
    if (frame.depth > maxDepth) return true
    if (Array.isArray(frame.value)) {
      for (const item of frame.value) stack.push({ value: item, depth: frame.depth + 1 })
      continue
    }
    if (!isPlainObject(frame.value)) continue
    for (const key of Object.keys(frame.value)) {
      const descriptor = Object.getOwnPropertyDescriptor(frame.value, key)
      // Stryker disable next-line ConditionalExpression,LogicalOperator: getters have no data value
      if (descriptor && Object.hasOwn(descriptor, 'value')) {
        stack.push({ value: descriptor.value, depth: frame.depth + 1 })
      }
    }
  }
  return false
}

/** Size first (S-7), then depth, unsafe keys, and row count. */
export function recordGuards(record: unknown, maxBytes: number): SchemaError[] {
  let bytes = 0
  try {
    bytes = utf8Length(JSON.stringify(record))
  } catch (error) {
    if (error instanceof RangeError) {
      return [errorOf('', 'limit', 'Record is nested too deeply', { limit: LIMITS.maxRecordDepth })]
    }
    return [errorOf('', 'limit', 'Record is not serialisable JSON', {})]
  }
  if (bytes > maxBytes) {
    return [errorOf('', 'limit', 'Record is too large', { limit: maxBytes })]
  }
  if (nestedTooDeep(record)) {
    return [errorOf('', 'limit', 'Record is nested too deeply', { limit: LIMITS.maxRecordDepth })]
  }

  const errors: SchemaError[] = []
  for (const hit of findUnsafeKeys(record)) {
    errors.push(errorOf(hit.pointer, 'unsafeKey', 'This field name is not allowed', { key: hit.key }))
  }
  walkArrays(record, errors)
  return errors
}

/** Count array rows. Depth is handled by nestedTooDeep before this runs. */
function walkArrays(value: unknown, errors: SchemaError[]): void {
  const stack: { value: unknown; pointer: string }[] = [{ value, pointer: '' }]
  while (stack.length > 0) {
    const frame = stack.pop() as { value: unknown; pointer: string }
    if (Array.isArray(frame.value)) {
      if (frame.value.length > LIMITS.maxArrayRows) {
        errors.push(errorOf(frame.pointer, 'limit', 'Too many rows', { limit: LIMITS.maxArrayRows }))
      }
      frame.value.forEach((item, index) => {
        stack.push({ value: item, pointer: `${frame.pointer}/${index}` })
      })
      continue
    }
    if (!isPlainObject(frame.value)) continue
    for (const key of Object.keys(frame.value)) {
      const descriptor = Object.getOwnPropertyDescriptor(frame.value, key)
      // Stryker disable next-line ConditionalExpression,LogicalOperator: getters have no data value
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) continue
      stack.push({ value: descriptor.value, pointer: joinPointer(frame.pointer, key) })
    }
  }
}
