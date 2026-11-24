import type { ErrorObject } from 'ajv'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { deepEqual } from './equal.js'
import { isPlainObject, readOwn } from './json.js'
import { BUILTIN_FORMATS } from './limits.js'
import { mapAjvErrors } from './map-errors.js'
import { getByPointer, joinPointer } from './pointer.js'
import { errorOf, type SchemaError } from './problem.js'
import type { CompileOptions } from './types.js'

type RegExpEngine = NonNullable<CompileOptions['regExp']>
type FormatCheck = (value: unknown) => boolean
type FormatRule = RegExp | boolean | { type?: string; validate?: FormatCheck }

class PatternError extends Error {}

interface Issue {
  path: string
  keyword: string
  params: Record<string, unknown>
}

interface Ctx {
  root: unknown
  issues: Issue[]
  regExp: RegExpEngine
  patterns: Map<string, RegExp>
  formats: Map<string, FormatRule>
  refs: string[]
}

const STRING_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'])

function asFormat(value: unknown): FormatRule | undefined {
  if (value instanceof RegExp || typeof value === 'boolean') return value
  if (typeof value === 'function') return { validate: value as FormatCheck }
  if (isPlainObject(value) && (typeof value.validate === 'function' || typeof value.type === 'string')) {
    return { type: typeof value.type === 'string' ? value.type : undefined, validate: value.validate as FormatCheck | undefined }
  }
  return undefined
}

export function builtinFormats(host: ReadonlyMap<string, RegExp> | undefined): Map<string, FormatRule> {
  const formats = new Map<string, FormatRule>()
  for (const name of BUILTIN_FORMATS) {
    const rule = asFormat(readOwn(fullFormats, name))
    if (rule !== undefined) formats.set(name, rule)
  }
  if (host) {
    for (const [name, pattern] of host) formats.set(name, pattern)
  }
  return formats
}

function patternOf(ctx: Ctx, source: string, flags: string): RegExp {
  const key = `${flags}\u0000${source}`
  const cached = ctx.patterns.get(key)
  if (cached) {
    cached.lastIndex = 0
    return cached
  }
  let compiled: RegExp
  try {
    compiled = ctx.regExp(source, flags)
  } catch {
    throw new PatternError(source)
  }
  ctx.patterns.set(key, compiled)
  compiled.lastIndex = 0
  return compiled
}

function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return isPlainObject(value)
    case 'null':
      return value === null
    default:
      return false
  }
}

function formatAccepts(rule: FormatRule, value: unknown, ctx: Ctx): boolean {
  if (rule === true) return true
  if (rule === false) return false
  if (rule instanceof RegExp) {
    if (typeof value !== 'string') return true
    return patternOf(ctx, rule.source, rule.flags).test(value)
  }
  if (!rule.validate) return false
  if (rule.type === 'number') {
    if (typeof value !== 'number') return true
    return rule.validate(value)
  }
  if (typeof value !== 'string') return true
  return rule.validate(value)
}

function holds(schema: unknown, data: unknown, path: string, ctx: Ctx): boolean {
  const issues: Issue[] = []
  apply(schema, data, path, { ...ctx, issues, refs: [...ctx.refs] })
  return issues.length === 0
}

function apply(schema: unknown, data: unknown, path: string, ctx: Ctx): void {
  if (schema === true) return
  if (schema === false) {
    ctx.issues.push({ path, keyword: 'not', params: {} })
    return
  }
  if (!isPlainObject(schema)) {
    ctx.issues.push({ path, keyword: 'schema', params: {} })
    return
  }
  if (typeof schema.$ref === 'string') {
    followRef(schema.$ref, data, path, ctx)
    return
  }
  if (!typeOk(schema, data, path, ctx)) return
  applyKeywords(schema, data, path, ctx)
}

function followRef(ref: string, data: unknown, path: string, ctx: Ctx): void {
  if (!ref.startsWith('#/')) {
    ctx.issues.push({ path, keyword: 'schema', params: { ref } })
    return
  }
  if (ctx.refs.includes(ref)) {
    ctx.issues.push({ path, keyword: 'schema', params: { ref } })
    return
  }
  const target = getByPointer(ctx.root, ref.slice(1))
  if (!target.found) {
    ctx.issues.push({ path, keyword: 'schema', params: { ref } })
    return
  }
  ctx.refs.push(ref)
  apply(target.value, data, path, ctx)
  ctx.refs.pop()
}

function typeOk(schema: Record<string, unknown>, data: unknown, path: string, ctx: Ctx): boolean {
  const declared = schema.type
  if (declared === undefined) return true
  const types = Array.isArray(declared) ? declared : [declared]
  const names = types.filter((item): item is string => typeof item === 'string')
  if (names.length !== types.length || names.some((name) => !STRING_TYPES.has(name))) {
    ctx.issues.push({ path, keyword: 'type', params: { type: declared } })
    return false
  }
  if (names.some((name) => matchesType(name, data))) return true
  ctx.issues.push({ path, keyword: 'type', params: { type: declared } })
  return false
}

function applyKeywords(schema: Record<string, unknown>, data: unknown, path: string, ctx: Ctx): void {
  if (typeof data === 'string') stringKeywords(schema, data, path, ctx)
  if (typeof data === 'number') numberKeywords(schema, data, path, ctx)
  if (Array.isArray(data)) arrayKeywords(schema, data, path, ctx)
  if (isPlainObject(data)) objectKeywords(schema, data, path, ctx)
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => deepEqual(item, data))) {
    ctx.issues.push({ path, keyword: 'enum', params: { allowedValues: schema.enum } })
  }
  if (Object.hasOwn(schema, 'const') && !deepEqual(schema.const, data)) {
    ctx.issues.push({ path, keyword: 'const', params: { allowedValue: schema.const } })
  }
  combinators(schema, data, path, ctx)
}

function stringKeywords(schema: Record<string, unknown>, data: string, path: string, ctx: Ctx): void {
  if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
    ctx.issues.push({ path, keyword: 'minLength', params: { limit: schema.minLength } })
  }
  if (typeof schema.maxLength === 'number' && data.length > schema.maxLength) {
    ctx.issues.push({ path, keyword: 'maxLength', params: { limit: schema.maxLength } })
  }
  if (typeof schema.pattern === 'string' && !patternOf(ctx, schema.pattern, 'u').test(data)) {
    ctx.issues.push({ path, keyword: 'pattern', params: { pattern: schema.pattern } })
  }
  if (typeof schema.format === 'string') {
    const rule = ctx.formats.get(schema.format)
    if (rule === undefined || !formatAccepts(rule, data, ctx)) {
      ctx.issues.push({ path, keyword: 'format', params: { format: schema.format } })
    }
  }
}

function numberKeywords(schema: Record<string, unknown>, data: number, path: string, ctx: Ctx): void {
  if (typeof schema.minimum === 'number' && data < schema.minimum) {
    ctx.issues.push({ path, keyword: 'minimum', params: { comparison: '>=', limit: schema.minimum } })
  }
  if (typeof schema.maximum === 'number' && data > schema.maximum) {
    ctx.issues.push({ path, keyword: 'maximum', params: { comparison: '<=', limit: schema.maximum } })
  }
  if (typeof schema.exclusiveMinimum === 'number' && data <= schema.exclusiveMinimum) {
    ctx.issues.push({ path, keyword: 'exclusiveMinimum', params: { comparison: '>', limit: schema.exclusiveMinimum } })
  }
  if (schema.exclusiveMinimum === true && typeof schema.minimum === 'number' && data <= schema.minimum) {
    ctx.issues.push({ path, keyword: 'exclusiveMinimum', params: { comparison: '>', limit: schema.minimum } })
  }
  if (typeof schema.exclusiveMaximum === 'number' && data >= schema.exclusiveMaximum) {
    ctx.issues.push({ path, keyword: 'exclusiveMaximum', params: { comparison: '<', limit: schema.exclusiveMaximum } })
  }
  if (schema.exclusiveMaximum === true && typeof schema.maximum === 'number' && data >= schema.maximum) {
    ctx.issues.push({ path, keyword: 'exclusiveMaximum', params: { comparison: '<', limit: schema.maximum } })
  }
  if (typeof schema.multipleOf === 'number') {
    const divisor = schema.multipleOf
    const quotient = divisor === 0 ? Number.NaN : data / divisor
    if (divisor === 0 || Math.abs(Math.round(quotient) - quotient) > 1e-8) {
      ctx.issues.push({ path, keyword: 'multipleOf', params: { multipleOf: divisor } })
    }
  }
  if (typeof schema.format === 'string') {
    const rule = ctx.formats.get(schema.format)
    if (rule !== undefined && !formatAccepts(rule, data, ctx)) {
      ctx.issues.push({ path, keyword: 'format', params: { format: schema.format } })
    }
  }
}

function arrayKeywords(schema: Record<string, unknown>, data: unknown[], path: string, ctx: Ctx): void {
  if (typeof schema.minItems === 'number' && data.length < schema.minItems) {
    ctx.issues.push({ path, keyword: 'minItems', params: { limit: schema.minItems } })
  }
  if (typeof schema.maxItems === 'number' && data.length > schema.maxItems) {
    ctx.issues.push({ path, keyword: 'maxItems', params: { limit: schema.maxItems } })
  }
  if (schema.uniqueItems === true) {
    for (let left = 0; left < data.length; left++) {
      for (let right = left + 1; right < data.length; right++) {
        if (deepEqual(data[left], data[right])) {
          ctx.issues.push({ path, keyword: 'uniqueItems', params: { i: left, j: right } })
          left = data.length
          break
        }
      }
    }
  }
  if (isPlainObject(schema.items) || schema.items === true || schema.items === false) {
    for (let index = 0; index < data.length; index++) {
      apply(schema.items, data[index], joinPointer(path, String(index)), ctx)
    }
  } else if (Array.isArray(schema.items)) {
    for (let index = 0; index < data.length; index++) {
      const child = joinPointer(path, String(index))
      if (index < schema.items.length) {
        apply(schema.items[index], data[index], child, ctx)
        continue
      }
      if (schema.additionalItems === false) {
        ctx.issues.push({ path: child, keyword: 'additionalItems', params: { limit: schema.items.length } })
      } else if (schema.additionalItems !== undefined && schema.additionalItems !== true) {
        apply(schema.additionalItems, data[index], child, ctx)
      }
    }
  }
  if (schema.contains !== undefined) {
    const matched = data.some((item, index) => holds(schema.contains, item, joinPointer(path, String(index)), ctx))
    if (!matched) ctx.issues.push({ path, keyword: 'contains', params: {} })
  }
}

function objectKeywords(schema: Record<string, unknown>, data: Record<string, unknown>, path: string, ctx: Ctx): void {
  const properties = isPlainObject(schema.properties) ? schema.properties : undefined
  const patterns = isPlainObject(schema.patternProperties) ? schema.patternProperties : undefined
  if (Array.isArray(schema.required)) {
    for (const name of schema.required) {
      if (typeof name === 'string' && !Object.hasOwn(data, name)) {
        ctx.issues.push({ path, keyword: 'required', params: { missingProperty: name } })
      }
    }
  }
  if (typeof schema.minProperties === 'number' && Object.keys(data).length < schema.minProperties) {
    ctx.issues.push({ path, keyword: 'minProperties', params: { limit: schema.minProperties } })
  }
  if (typeof schema.maxProperties === 'number' && Object.keys(data).length > schema.maxProperties) {
    ctx.issues.push({ path, keyword: 'maxProperties', params: { limit: schema.maxProperties } })
  }
  for (const key of Object.keys(data)) {
    const childPath = joinPointer(path, key)
    const value = readOwn(data, key)
    if (properties && Object.hasOwn(properties, key)) apply(readOwn(properties, key), value, childPath, ctx)
    let patterned = false
    if (patterns) {
      for (const source of Object.keys(patterns)) {
        if (!patternOf(ctx, source, 'u').test(key)) continue
        patterned = true
        apply(readOwn(patterns, source), value, childPath, ctx)
      }
    }
    const declared = properties !== undefined && Object.hasOwn(properties, key)
    if (!declared && !patterned && schema.additionalProperties !== undefined && schema.additionalProperties !== true) {
      if (schema.additionalProperties === false) {
        ctx.issues.push({ path, keyword: 'additionalProperties', params: { additionalProperty: key } })
      } else {
        apply(schema.additionalProperties, value, childPath, ctx)
      }
    }
    if (schema.propertyNames !== undefined && !holds(schema.propertyNames, key, childPath, ctx)) {
      ctx.issues.push({ path: childPath, keyword: 'propertyNames', params: {} })
    }
  }
  if (isPlainObject(schema.dependencies)) {
    for (const key of Object.keys(schema.dependencies)) {
      if (!Object.hasOwn(data, key)) continue
      const dependency = readOwn(schema.dependencies, key)
      if (Array.isArray(dependency)) {
        for (const name of dependency) {
          if (typeof name === 'string' && !Object.hasOwn(data, name)) {
            ctx.issues.push({
              path,
              keyword: 'dependencies',
              params: { property: key, missingProperty: name, deps: dependency.join(', '), depsCount: dependency.length },
            })
          }
        }
      } else {
        apply(dependency, data, path, ctx)
      }
    }
  }
}

function combinators(schema: Record<string, unknown>, data: unknown, path: string, ctx: Ctx): void {
  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) apply(branch, data, path, ctx)
  }
  if (Array.isArray(schema.anyOf) && !schema.anyOf.some((branch) => holds(branch, data, path, ctx))) {
    ctx.issues.push({ path, keyword: 'anyOf', params: {} })
  }
  if (Array.isArray(schema.oneOf)) {
    let matched = 0
    for (const branch of schema.oneOf) {
      if (holds(branch, data, path, ctx)) matched += 1
    }
    if (matched !== 1) ctx.issues.push({ path, keyword: 'oneOf', params: { passingSchemas: matched } })
  }
  if (schema.not !== undefined && holds(schema.not, data, path, ctx)) {
    ctx.issues.push({ path, keyword: 'not', params: {} })
  }
  if (schema.if !== undefined) {
    if (holds(schema.if, data, path, ctx)) {
      if (schema.then !== undefined) apply(schema.then, data, path, ctx)
    } else if (schema.else !== undefined) {
      apply(schema.else, data, path, ctx)
    }
  }
}

function mapIssues(issues: Issue[], schema: unknown): SchemaError[] {
  const errors = issues.map((issue) => ({
    instancePath: issue.path,
    schemaPath: '',
    keyword: issue.keyword,
    params: issue.params,
  })) as ErrorObject[]
  return mapAjvErrors(errors, schema)
}

export function interpretRecord(
  schema: unknown,
  record: unknown,
  regExp: RegExpEngine,
  formats: Map<string, FormatRule>,
): SchemaError[] {
  const ctx: Ctx = {
    root: schema,
    issues: [],
    regExp,
    patterns: new Map(),
    formats,
    refs: [],
  }
  try {
    apply(schema, record, '', ctx)
  } catch (error) {
    if (error instanceof PatternError) {
      return [errorOf('', 'pattern', 'Pattern could not be compiled', { pattern: error.message })]
    }
    throw error
  }
  return mapIssues(ctx.issues, schema)
}
