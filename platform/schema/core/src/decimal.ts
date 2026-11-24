import { currencyDecimals, isKnownCurrency } from '@loomtiq/money'
import { isPlainObject, readOwn } from './json.js'
import { LIMITS } from './limits.js'
import { problem, type SchemaProblem } from './problem.js'

/**
 * Money and decimal quantities are decimal strings (technical plan D14). The Data Schema
 * declares them as `type: "string"` with a canonical pattern, and `x-loomtiq` carries the
 * scale, so the validator, the renderers and the server all read the same declaration.
 */
export type DecimalKind = 'money' | 'decimal'

export interface DecimalSpec {
  kind: DecimalKind
  /** Decimal places a value may have. A value with more places is rejected, never rounded. */
  scale: number
  /** False when the pattern forbids a minus sign. */
  signed: boolean
  currency?: string
  currencyPointer?: string
}

/** Keywords that compare numbers. They do nothing on a string, so a decimal field may not carry them. */
const NUMERIC_BOUNDS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'] as const

/** `^-?(0|[1-9][0-9]*)(\.[0-9]{1,N})?$`. Scale 0 allows whole numbers only. */
/** Decimal places of a currency in the money table, or undefined for a code that is not in it. */
export function currencyScale(code: unknown): number | undefined {
  return typeof code === 'string' && isKnownCurrency(code) ? currencyDecimals(code) : undefined
}

export function decimalPattern(scale: number, signed = true): string {
  assertScale(scale)
  const sign = signed ? '-?' : ''
  const fraction = scale === 0 ? '' : `(\\.[0-9]{1,${scale}})?`
  return `^${sign}(0|[1-9][0-9]*)${fraction}$`
}

function assertScale(scale: number): void {
  if (!Number.isInteger(scale) || scale < 0 || scale > LIMITS.maxDecimalScale) {
    throw new RangeError(`Scale must be a whole number from 0 to ${LIMITS.maxDecimalScale}.`)
  }
}

const patternCache = new Map<string, RegExp>()

/** True when `text` is a canonical decimal string with at most `scale` places. */
export function isDecimalText(text: unknown, scale: number, signed = true): boolean {
  if (typeof text !== 'string') return false
  const source = decimalPattern(scale, signed)
  let pattern = patternCache.get(source)
  if (!pattern) {
    pattern = new RegExp(source)
    patternCache.set(source, pattern)
  }
  return pattern.test(text)
}

/** The grammar a decimal string has before any scale is applied. Used to tell a number from a formula. */
export function isDecimalGrammar(text: string): boolean {
  return /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(text)
}

/** Decimal places in a decimal string that matches `isDecimalGrammar`. */
export function decimalPlaces(text: string): number {
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

/** The decimal declaration on a schema node, or undefined when the node is not a decimal field. */
export function decimalSpecOf(node: unknown): DecimalSpec | undefined {
  if (!isPlainObject(node)) return undefined
  const extension = readOwn(node, 'x-loomtiq')
  if (!isPlainObject(extension)) return undefined
  const kind = readOwn(extension, 'type')
  const scale = readOwn(extension, 'scale')
  if (kind !== 'money' && kind !== 'decimal') return undefined
  if (typeof scale !== 'number' || !Number.isInteger(scale) || scale < 0 || scale > LIMITS.maxDecimalScale) return undefined
  const currency = readOwn(extension, 'currency')
  const currencyPointer = readOwn(extension, 'currencyPointer')
  return {
    kind,
    scale,
    signed: readOwn(extension, 'signed') !== false,
    ...(typeof currency === 'string' ? { currency } : {}),
    ...(typeof currencyPointer === 'string' ? { currencyPointer } : {}),
  }
}

function isStringType(type: unknown): boolean {
  if (type === 'string') return true
  return Array.isArray(type) && type.includes('string') && type.every((item) => item === 'string' || item === 'null')
}

/** Errors for a node that declares `x-loomtiq.type` money or decimal but is not a decimal-string field. */
export function decimalProblems(node: Record<string, unknown>, pointer: string): SchemaProblem[] {
  const extension = readOwn(node, 'x-loomtiq')
  if (!isPlainObject(extension)) return []
  const kind = readOwn(extension, 'type')
  if (kind !== 'money' && kind !== 'decimal') return []
  const found: SchemaProblem[] = []
  const label = kind === 'money' ? 'Money' : 'A decimal field'
  const spec = decimalSpecOf(node)
  if (!spec) {
    found.push(
      problem('error', 'DECIMAL_SCALE', pointer, `${label} needs a whole-number scale from 0 to ${LIMITS.maxDecimalScale}`),
    )
    return found
  }
  if (!isStringType(node.type)) {
    found.push(
      problem('error', 'DECIMAL_TYPE', pointer, `${label} is a decimal string, so the type must be "string" and not a number`),
    )
  }
  const expected = decimalPattern(spec.scale, spec.signed)
  if (node.pattern !== expected) {
    found.push(problem('error', 'DECIMAL_PATTERN', pointer, `${label} needs the pattern ${expected}`))
  }
  for (const keyword of NUMERIC_BOUNDS) {
    if (Object.hasOwn(node, keyword)) {
      found.push(
        problem('error', 'DECIMAL_BOUNDS', pointer, `"${keyword}" is not enforced on a decimal string, so it is not allowed here`),
      )
    }
  }
  if (spec.currency !== undefined) {
    if (!isKnownCurrency(spec.currency)) {
      found.push(problem('error', 'UNKNOWN_CURRENCY', pointer, `Currency ${spec.currency} is not in the currency table`))
    } else if (kind === 'money' && currencyDecimals(spec.currency) !== spec.scale) {
      found.push(
        problem(
          'error',
          'DECIMAL_SCALE',
          pointer,
          `${spec.currency} has ${currencyDecimals(spec.currency)} decimal places, so the scale must match`,
        ),
      )
    }
  }
  return found
}
