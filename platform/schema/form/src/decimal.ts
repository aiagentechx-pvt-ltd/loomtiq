import {
  addDecimal,
  compareDecimal,
  formatDecimal,
  parseDecimal,
  plainString,
  roundExact,
} from '@loomtiq/decimal'
import { currencyDecimals, formatMoney as formatMoneyAmount, money } from '@loomtiq/money'
import { decimalPlaces, isDecimalGrammar } from '@loomtiq/schema-core'

/**
 * Money and decimal values are strings. Arithmetic and formatting go through
 * `@loomtiq/decimal` and `@loomtiq/money`, so no step turns an amount into a JavaScript number.
 */

/** A decimal string, or a whole JSON number, as an exact operand. Anything else has no value. */
export function operandOf(value: unknown): string | undefined {
  if (typeof value === 'string') return isDecimalGrammar(value) ? value : undefined
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  return undefined
}

/** The exact product of the operands, rounded half up to `scale` when a scale is known. */
export function multiplyExact(operands: readonly string[], scale: number | undefined): string {
  const product = operands.reduce((total, operand) => total.times(parseDecimal(operand)), parseDecimal('1'))
  return scale === undefined ? plainString(product) : roundExact(product, scale, 'half-up')
}

export function sumExact(values: readonly string[]): string {
  return values.reduce((total, value) => addDecimal(total, value), '0')
}

export function extremeOf(values: readonly string[], pick: 'min' | 'max'): string {
  const [first, ...rest] = values
  if (first === undefined) return '0'
  return rest.reduce((best, value) => {
    const order = compareDecimal(value, best)
    return (pick === 'min' ? order < 0 : order > 0) ? value : best
  }, first)
}

/** Pads an exact value to `scale` places. A value with more places is kept as it is, never rounded. */
export function padToScale(value: string, scale: number | undefined): string {
  if (scale === undefined || decimalPlaces(value) >= scale) return value
  return parseDecimal(value).toFixed(scale)
}

export function formatDecimalText(locale: string, amount: string, scale: number): string {
  return formatDecimal(amount, locale, Math.max(scale, decimalPlaces(amount)))
}

/**
 * Formats a money amount for a currency code. An amount with more places than the currency
 * (a unit price at scale 4) keeps every place. Throws for a currency outside the money table.
 */
export function formatMoneyText(locale: string, code: string, amount: string, scale: number): string {
  if (decimalPlaces(amount) > currencyDecimals(code)) return `${code} ${formatDecimalText(locale, amount, scale)}`
  return formatMoneyAmount(money(amount, code), locale)
}
