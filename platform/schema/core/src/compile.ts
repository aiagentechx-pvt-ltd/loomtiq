import { Ajv, type AnySchema } from 'ajv'
import addFormatsPlugin from 'ajv-formats'
import { canonicalJson, contentHash } from './canonical.js'
import { recordGuards } from './guards.js'
import { inspectSchema } from './inspect.js'
import { isPlainObject } from './json.js'
import { BUILTIN_FORMAT_SET, LIMITS } from './limits.js'
import { builtinFormats, interpretRecord } from './interpreter.js'
import { mapAjvErrors } from './map-errors.js'
import { problem, type SchemaError, type SchemaProblem } from './problem.js'
import type { CompiledValidator, CompileOptions } from './types.js'

const addFormats = addFormatsPlugin as unknown as (ajv: Ajv) => Ajv

const builtinCache = new Map<string, CompiledValidator>()
const engineCaches = new WeakMap<NonNullable<CompileOptions['regExp']>, Map<string, CompiledValidator>>()
const validateBodies = new WeakMap<CompiledValidator, (record: unknown, guards: boolean) => SchemaError[]>()

function cacheFor(regExp: CompileOptions['regExp']): Map<string, CompiledValidator> {
  if (!regExp) return builtinCache
  let found = engineCaches.get(regExp)
  if (!found) {
    found = new Map()
    engineCaches.set(regExp, found)
  }
  return found
}

function hashSchema(dataSchema: unknown): string {
  try {
    return contentHash(dataSchema)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Schema could not be canonicalised'
    throw new SchemaCompileError([problem('error', 'SCHEMA', '', message)])
  }
}

function remember(cache: Map<string, CompiledValidator>, key: string, compiled: CompiledValidator): void {
  cache.delete(key)
  cache.set(key, compiled)
  while (cache.size > LIMITS.validatorCacheSize) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

export class SchemaCompileError extends Error {
  readonly problems: SchemaProblem[]

  constructor(problems: SchemaProblem[]) {
    super(problems.map((item) => item.message).join('; ') || 'Schema could not be compiled')
    this.name = 'SchemaCompileError'
    this.problems = problems
  }
}

export function compileDataSchema(dataSchema: unknown, options: CompileOptions = {}): CompiledValidator {
  if (options.engine !== undefined && options.engine !== 'ajv' && options.engine !== 'interpreter') {
    throw new SchemaCompileError([problem('error', 'UNSUPPORTED_ENGINE', '', 'Unknown validator engine.')])
  }
  const formats = mergedFormats(options.formats)
  const inspection = inspectSchema(dataSchema, { formats: [...formats.keys()] })
  if (inspection.problems.length > 0) throw new SchemaCompileError(inspection.problems)

  const maxRecordBytes = options.maxRecordBytes ?? LIMITS.maxRecordBytes
  const hash = hashSchema(dataSchema)
  const key = `${hash}:${maxRecordBytes}:${formatKey(formats)}:${options.engine === 'interpreter' ? 'interpreter' : 'ajv'}`
  const cache = cacheFor(options.regExp)
  const cached = cache.get(key)
  if (cached) {
    cache.delete(key)
    cache.set(key, cached)
    return cached
  }

  let schema: unknown
  try {
    schema = structuredClone(dataSchema)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Schema could not be cloned'
    throw new SchemaCompileError([problem('error', 'SCHEMA', '', message)])
  }

  if (options.engine === 'interpreter') {
    const rules = builtinFormats(formats)
    const regExp = options.regExp ?? ((pattern: string, flags: string) => new RegExp(pattern, flags))
    return seal(hash, cache, key, (record, guards) => {
      if (guards) {
        const found = recordGuards(record, maxRecordBytes)
        if (found.length > 0) return found
      }
      return interpretRecord(schema, record, regExp, rules)
    })
  }

  const ajv = new Ajv({
    allErrors: true,
    strict: true,
    strictRequired: false,
    allowUnionTypes: true,
    multipleOfPrecision: 8,
    coerceTypes: false,
    useDefaults: false,
    removeAdditional: false,
    ...(options.regExp
      ? { code: { regExp: options.regExp as unknown as { (pattern: string, flags: string): RegExp; code: string } } }
      : {}),
  })
  addFormats(ajv)
  ajv.addKeyword('x-loomtiq')
  for (const keyword of inspection.unknownKeywords) {
    if (keyword !== 'x-loomtiq') ajv.addKeyword(keyword)
  }
  for (const [name, pattern] of formats) {
    if (!BUILTIN_FORMAT_SET.has(name)) ajv.addFormat(name, pattern)
  }

  let validateFn: ReturnType<Ajv['compile']>
  try {
    validateFn = ajv.compile(schema as AnySchema)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Schema could not be compiled'
    throw new SchemaCompileError([problem('error', 'SCHEMA', '', message)])
  }

  const run = (record: unknown, guards: boolean): SchemaError[] => {
    if (guards) {
      const found = recordGuards(record, maxRecordBytes)
      if (found.length > 0) return found
    }
    const valid = validateFn(record)
    if (valid) return []
    return mapAjvErrors(validateFn.errors, schema)
  }
  return seal(hash, cache, key, run)
}

function seal(
  hash: string,
  cache: Map<string, CompiledValidator>,
  key: string,
  run: (record: unknown, guards: boolean) => SchemaError[],
): CompiledValidator {
  const compiled: CompiledValidator = {
    hash,
    validate(record: unknown) {
      return run(record, true)
    },
  }
  validateBodies.set(compiled, run)
  remember(cache, key, compiled)
  return compiled
}

/** Internal. `guards: false` is only for validateSubmission, which already ran recordGuards. */
export function validateCompiled(validator: CompiledValidator, record: unknown, guards: boolean): SchemaError[] {
  const body = validateBodies.get(validator)
  if (!body) return validator.validate(record)
  return body(record, guards)
}

export function validateRecord(validator: CompiledValidator, record: unknown) {
  return validator.validate(record)
}

const globalFormats = new Map<string, RegExp>()

export function registerFormat(name: string, pattern: RegExp): void {
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name)) {
    throw new TypeError(`Format name "${name}" is not allowed`)
  }
  if (pattern.source.length > LIMITS.maxPatternLength) {
    throw new TypeError(`Format pattern is longer than ${LIMITS.maxPatternLength} characters`)
  }
  globalFormats.set(name, pattern)
}

export function clearFormats(): void {
  globalFormats.clear()
}

export function registeredFormatNames(): string[] {
  return [...globalFormats.keys()]
}

function mergedFormats(local: Readonly<Record<string, RegExp>> | undefined): Map<string, RegExp> {
  const merged = new Map(globalFormats)
  if (local) {
    for (const [name, pattern] of Object.entries(local)) merged.set(name, pattern)
  }
  return merged
}

function formatKey(formats: Map<string, RegExp>): string {
  const entries = [...formats.entries()]
    .filter(([name]) => !BUILTIN_FORMAT_SET.has(name))
    .map(([name, pattern]) => [name, pattern.source, pattern.flags])
  return canonicalJson(entries)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value)
}
