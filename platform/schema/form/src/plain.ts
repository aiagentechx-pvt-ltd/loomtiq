import { LIMITS, UNSAFE_KEYS } from '@loomtiq/schema-core'

const UNSAFE = new Set<string>(UNSAFE_KEYS)

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function readOwn(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  if (!descriptor || !Object.hasOwn(descriptor, 'value')) return undefined
  return descriptor.value
}

export function jsonType(schema: Record<string, unknown>): string | undefined {
  const type = schema.type
  if (typeof type === 'string') return type
  if (Array.isArray(type)) {
    return type.find((item) => item !== 'null' && typeof item === 'string')
  }
  if (isRecord(schema.properties)) return 'object'
  return undefined
}

/** Copy own data properties onto null-prototype objects. `__proto__` stays a key. */
export function plainCopy(value: unknown, depth = 0): unknown {
  if (depth > LIMITS.maxRecordDepth) throw new RangeError('Record is nested too deeply')
  if (Array.isArray(value)) return value.map((item) => plainCopy(item, depth + 1))
  if (!isRecord(value)) return value
  const out = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(value)) {
    const child = plainCopy(readOwn(value, key), depth + 1)
    if (child === undefined) continue
    Object.defineProperty(out, key, { value: child, enumerable: true, writable: true, configurable: true })
  }
  return out
}

export function isUnsafeKey(key: string): boolean {
  return UNSAFE.has(key)
}

/** Text for a JSON value. Objects use JSON so a null-prototype value does not throw. */
export function scalarText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (value == null) return ''
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    return ''
  }
}

/** A normal object RHF can store. Unsafe keys stay own data properties. */
export function toFormValue(value: unknown): unknown {
  const copied = plainCopy(value)
  return revive(copied)
}

function revive(value: unknown): unknown {
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    Object.defineProperty(out, key, {
      value: revive(readOwn(value, key)),
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return out
}
