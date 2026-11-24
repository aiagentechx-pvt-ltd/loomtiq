import { isPlainObject, readOwn } from './json.js'
import { LIMITS, UNSAFE_KEYS } from './limits.js'
import { sha256Hex } from './sha256.js'

const UNSAFE = new Set<string>(UNSAFE_KEYS)

/** `-0` and `0` are the same JSON number. `Object.is` can tell them apart; `JSON.stringify` cannot. */
export function normalizeNumber(value: number): number {
  if (Object.is(value, -0)) return 0
  return value
}

/**
 * Canonical JSON is the value with object keys sorted by UTF-16 code units
 * and no insignificant whitespace. Unknown keys are kept. Non-finite numbers,
 * `undefined`, and non-plain objects are rejected rather than coerced.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value, 1))
}

export function contentHash(value: unknown): string {
  return sha256Hex(canonicalJson(value))
}

function sortValue(value: unknown, depth: number): unknown {
  if (depth > LIMITS.maxRecordDepth) throw new TypeError('canonicalJson rejects values nested too deeply')
  if (value === null) return null
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('canonicalJson rejects non-finite numbers')
    return normalizeNumber(value)
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (item === undefined) throw new TypeError('canonicalJson rejects undefined array elements')
      return sortValue(item, depth + 1)
    })
  }
  if (isPlainObject(value)) {
    const sorted = Object.create(null) as Record<string, unknown>
    for (const key of Object.keys(value).sort()) {
      if (UNSAFE.has(key)) throw new TypeError(`canonicalJson rejects unsafe key "${key}"`)
      const child = readOwn(value, key)
      if (child === undefined) throw new TypeError('canonicalJson rejects undefined object values')
      sorted[key] = sortValue(child, depth + 1)
    }
    return sorted
  }
  throw new TypeError('canonicalJson rejects non-JSON values')
}
