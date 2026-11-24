import { Ajv, type AnySchema } from 'ajv'
import addFormatsPlugin from 'ajv-formats'
import { canonicalJson } from './canonical.js'
import { isPlainObject } from './json.js'
import { LIMITS } from './limits.js'
import type { CompileOptions } from './types.js'
import { findUnsafeKeys } from './unsafe.js'
import { utf8Length } from './utf8.js'

const addFormats = addFormatsPlugin as unknown as (ajv: Ajv) => Ajv

export type SchemaMatch = true | false | 'unchecked'

type RegExpEngine = NonNullable<CompileOptions['regExp']>

const defaultCache = new Map<string, (data: unknown) => boolean | undefined>()
const engineCaches = new WeakMap<RegExpEngine, Map<string, (data: unknown) => boolean | undefined>>()

function cacheFor(regExp: RegExpEngine | undefined): Map<string, (data: unknown) => boolean | undefined> {
  if (!regExp) return defaultCache
  let found = engineCaches.get(regExp)
  if (!found) {
    found = new Map()
    engineCaches.set(regExp, found)
  }
  return found
}

function remember(cache: Map<string, (data: unknown) => boolean | undefined>, key: string, body: (data: unknown) => boolean | undefined): void {
  // Stryker disable next-line CallExpression: remember only runs for a key that is not cached yet, so deleting it changes nothing
  cache.delete(key)
  cache.set(key, body)
  while (cache.size > LIMITS.validatorCacheSize) {
    // The size check means the map is not empty, so the oldest key is present.
    const oldest = cache.keys().next().value as string
    cache.delete(oldest)
  }
}

/**
 * Whether `value` satisfies a schema fragment (an `if` branch).
 * `'unchecked'` means the fragment could not be compiled; callers must show that
 * instead of treating the condition as true or false.
 * Byte size is decided before the unsafe-key walk (S-7).
 */
export function schemaMatches(schema: unknown, value: unknown, options?: { regExp?: RegExpEngine }): SchemaMatch {
  if (!isPlainObject(schema)) return 'unchecked'
  let bytes = 0
  try {
    bytes = utf8Length(JSON.stringify(schema))
  } catch {
    return 'unchecked'
  }
  if (bytes > LIMITS.maxSchemaBytes) return 'unchecked'
  // Stryker disable next-line ConditionalExpression: canonicalJson rejects an unsafe key too, so the match stays unchecked
  if (findUnsafeKeys(schema).length > 0) return 'unchecked'
  // Stryker disable next-line StringLiteral: the key is assigned before it is read
  let key = ''
  try {
    key = canonicalJson(schema)
  } catch {
    return 'unchecked'
  }
  const cache = cacheFor(options?.regExp)
  let body = cache.get(key)
  if (!body) {
    body = compile(schema, options?.regExp)
    remember(cache, key, body)
  }
  const matched = body(value)
  if (matched === undefined) return 'unchecked'
  return matched
}

// Stryker disable all: clearing the cache cannot change a later match; the fragment compiles to the same result
export function clearSchemaMatchCache(): void {
  defaultCache.clear()
}
// Stryker restore all

function compile(schema: Record<string, unknown>, regExp: RegExpEngine | undefined): (data: unknown) => boolean | undefined {
  try {
    const ajv = new Ajv({
      // Stryker disable next-line BooleanLiteral: allErrors does not change the boolean match
      allErrors: true,
      strict: true,
      // rjsf `if` schemas use `properties` without `type`. strictTypes rejects those fragments.
      // Record validation stays strict; this compiler only answers whether an `if` matches.
      strictTypes: false,
      strictRequired: false,
      // Stryker disable next-line BooleanLiteral: strictTypes is false, so Ajv never reads allowUnionTypes
      allowUnionTypes: true,
      multipleOfPrecision: 8,
      coerceTypes: false,
      useDefaults: false,
      removeAdditional: false,
      ...(regExp ? { code: { regExp: regExp as unknown as { (pattern: string, flags: string): RegExp; code: string } } } : {}),
    })
    addFormats(ajv)
    ajv.addKeyword('x-loomtiq')
    const validate = ajv.compile(schema as AnySchema)
    return (data: unknown) => validate(data) === true
  } catch {
    return () => undefined
  }
}
