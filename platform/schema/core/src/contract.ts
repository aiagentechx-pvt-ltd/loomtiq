import './zod-jitless.js'
import { z } from 'zod'
import { decimalPattern, decimalSpecOf } from './decimal.js'
import { validateDefinition } from './definition.js'
import { isPlainObject, ownKeys, readOwn } from './json.js'
import { BUILTIN_FORMAT_SET, DRAFT_07, LIMITS } from './limits.js'
import type { SchemaProblem } from './problem.js'
import type { Tier } from './types.js'

export interface MoneyStringOptions {
  /** Decimal places of the amount. For a fixed currency this equals the currency's own places. */
  scale: number
  /** A fixed ISO 4217 code. Leave it out when the currency is another field of the record. */
  currency?: string
  /** Pointer to the field that holds the currency, such as `/currency`. */
  currencyPointer?: string
  /** `false` forbids a minus sign. */
  signed?: boolean
}

export interface DecimalStringOptions {
  scale: number
  signed?: boolean
}

function decimalSchema(extension: Record<string, unknown>, scale: number, signed: boolean) {
  const pattern = decimalPattern(scale, signed)
  const places = scale === 0 ? 'a whole number' : `a number with at most ${scale} decimal places`
  return z
    .string()
    .regex(new RegExp(pattern), `Enter ${places}${signed ? '' : ' and no minus sign'}, without grouping or an exponent`)
    .meta({ 'x-loomtiq': { ...extension, scale, ...(signed ? {} : { signed: false }) } })
}

/**
 * A money amount in a zod contract: a decimal string with a fixed scale.
 * `dataSchemaFromZod` turns it into the money form the renderers accept.
 */
export function moneyString(options: MoneyStringOptions) {
  return decimalSchema(
    {
      type: 'money',
      ...(options.currency === undefined ? {} : { currency: options.currency }),
      ...(options.currencyPointer === undefined ? {} : { currencyPointer: options.currencyPointer }),
    },
    options.scale,
    options.signed !== false,
  )
}

/** A quantity, rate or other exact decimal in a zod contract. */
export function decimalString(options: DecimalStringOptions) {
  return decimalSchema({ type: 'decimal' }, options.scale, options.signed !== false)
}

export interface ZodDataSchemaOptions {
  /**
   * `input` describes what a form submits, so a field with a default is optional.
   * `output` describes the parsed value, so a field with a default is required.
   */
  io?: 'input' | 'output'
}

export interface ZodDataSchema {
  dataSchema: Record<string, unknown>
  tier: Tier
  warnings: SchemaProblem[]
}

export class ContractBridgeError extends Error {
  readonly problems: SchemaProblem[]

  constructor(problems: SchemaProblem[]) {
    super(problems.map((item) => `${item.pointer || '/'}: ${item.message}`).join('; ') || 'The contract is not a Data Schema')
    this.name = 'ContractBridgeError'
    this.problems = problems
  }
}

/**
 * Turns a zod 4 schema into a draft-07 Data Schema the renderers accept. The result passes
 * `validateDefinition`, or this throws `ContractBridgeError` with the problems. A zod feature
 * that has no place in the profile (unions of objects, transforms, and so on) is therefore a
 * visible error, never a silently dropped constraint.
 *
 * Decimal strings are recognised in two ways. `moneyString` and `decimalString` carry the
 * scale. A plain string whose pattern is the canonical decimal pattern becomes a `decimal`
 * field. Money has no other marker, so declare it with `moneyString`.
 */
export function dataSchemaFromZod(schema: z.ZodType, options: ZodDataSchemaOptions = {}): ZodDataSchema {
  let exported: unknown
  try {
    exported = z.toJSONSchema(schema, { target: 'draft-7', io: options.io ?? 'input', unrepresentable: 'throw' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The contract cannot be exported'
    throw new ContractBridgeError([{ level: 'error', code: 'CONTRACT', pointer: '', message }])
  }
  if (!isPlainObject(exported)) {
    throw new ContractBridgeError([{ level: 'error', code: 'CONTRACT', pointer: '', message: 'The contract is not an object schema' }])
  }
  const dataSchema = exported
  dataSchema.$schema = DRAFT_07
  normalise(dataSchema)
  const report = validateDefinition({ dataSchema, uiSchema: {} })
  if (report.errors.length > 0) throw new ContractBridgeError(report.errors)
  return { dataSchema, tier: report.tier, warnings: report.warnings }
}

function normalise(node: unknown): void {
  if (!isPlainObject(node)) return
  closeObject(node)
  trimFormatPattern(node)
  markDecimal(node)
  const properties = readOwn(node, 'properties')
  if (isPlainObject(properties)) {
    for (const name of ownKeys(properties)) normalise(readOwn(properties, name))
  }
  const items = readOwn(node, 'items')
  if (Array.isArray(items)) items.forEach((item) => normalise(item))
  else normalise(items)
  for (const keyword of ['if', 'then', 'else', 'additionalProperties'] as const) normalise(readOwn(node, keyword))
  const allOf = readOwn(node, 'allOf')
  if (Array.isArray(allOf)) allOf.forEach((item) => normalise(item))
  const definitions = readOwn(node, 'definitions')
  if (isPlainObject(definitions)) {
    for (const name of ownKeys(definitions)) normalise(readOwn(definitions, name))
  }
}

/** An object that does not say otherwise accepts unknown keys. The Data Schema profile does not. */
function closeObject(node: Record<string, unknown>): void {
  const isObject = node.type === 'object' || (Array.isArray(node.type) && node.type.includes('object'))
  if (isObject && !Object.hasOwn(node, 'additionalProperties') && !Object.hasOwn(node, 'patternProperties')) {
    node.additionalProperties = false
  }
}

/** A named format already says what the long generated pattern says, and the pattern may exceed the limit. */
function trimFormatPattern(node: Record<string, unknown>): void {
  const { format, pattern } = node
  if (typeof format === 'string' && typeof pattern === 'string' && BUILTIN_FORMAT_SET.has(format) && pattern.length > LIMITS.maxPatternLength) {
    Reflect.deleteProperty(node, 'pattern')
  }
}

/** A string whose pattern is exactly the canonical decimal pattern is a decimal field. */
function markDecimal(node: Record<string, unknown>): void {
  if (node.type !== 'string' && !(Array.isArray(node.type) && node.type.includes('string'))) return
  if (typeof node.pattern !== 'string' || decimalSpecOf(node) !== undefined) return
  if (isPlainObject(readOwn(node, 'x-loomtiq'))) return
  for (let scale = 0; scale <= LIMITS.maxDecimalScale; scale += 1) {
    for (const signed of [true, false]) {
      if (node.pattern === decimalPattern(scale, signed)) {
        node['x-loomtiq'] = { type: 'decimal', scale, ...(signed ? {} : { signed: false }) }
        return
      }
    }
  }
}
