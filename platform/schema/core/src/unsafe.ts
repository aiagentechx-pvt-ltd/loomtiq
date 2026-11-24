import { isPlainObject } from './json.js'
import { UNSAFE_KEYS } from './limits.js'
import { joinPointer } from './pointer.js'

const UNSAFE = new Set<string>(UNSAFE_KEYS)

export interface UnsafeHit {
  pointer: string
  key: string
}

/** Iterative own-property walk. Callers reject over-deep values before this runs. */
export function findUnsafeKeys(value: unknown): UnsafeHit[] {
  const hits: UnsafeHit[] = []
  const stack: { value: unknown; pointer: string }[] = [{ value, pointer: '' }]
  while (stack.length > 0) {
    const frame = stack.pop() as { value: unknown; pointer: string }
    if (Array.isArray(frame.value)) {
      frame.value.forEach((item, index) => {
        stack.push({ value: item, pointer: `${frame.pointer}/${index}` })
      })
      continue
    }
    if (!isPlainObject(frame.value)) continue
    for (const key of Object.keys(frame.value)) {
      const child = joinPointer(frame.pointer, key)
      if (UNSAFE.has(key)) hits.push({ pointer: child, key })
      const descriptor = Object.getOwnPropertyDescriptor(frame.value, key)
      // Stryker disable next-line ConditionalExpression,LogicalOperator: getters have no data value
      if (descriptor && Object.hasOwn(descriptor, 'value')) {
        stack.push({ value: descriptor.value, pointer: child })
      }
    }
  }
  return hits
}
