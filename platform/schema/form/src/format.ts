import { getByPointer, type SchemaError } from '@loomtiq/schema-core'

export { formatDateValue } from './date-format.js'

const numberFormats = new Map<string, Intl.NumberFormat>()

/** Omitted locale uses English so the server render and the browser agree. */
export function localeOf(locale: string | undefined): string {
  return locale || 'en'
}

export function formatNumber(locale: string, digits: number | undefined, value: number): string {
  const loc = localeOf(locale)
  const key = `${loc}\u0000${digits ?? ''}`
  let format = numberFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat(loc, {
      useGrouping: true,
      ...(digits === undefined ? {} : { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    })
    numberFormats.set(key, format)
  }
  return format.format(value)
}

export function clearFormatCache(): void {
  numberFormats.clear()
}

export function resolveCurrency(
  field: { currencyPointer?: string; currency?: string },
  record: unknown,
): { ok: true; code: string } | { ok: false; message: string } {
  if (field.currencyPointer) {
    const hit = getByPointer(record, field.currencyPointer)
    return currencyOf(hit.found ? hit.value : undefined)
  }
  return currencyOf(field.currency)
}

/**
 * Decimal places implied by `multipleOf`, including exponent form (`1e-7` is 7, `2.5e-7` is 8).
 * `scaleOf` uses the same count.
 */
export function decimals(multipleOf: number): number {
  if (!Number.isFinite(multipleOf) || multipleOf === 0) return 0
  const match = /^(-?\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(multipleOf.toExponential())
  if (!match) return 0
  const fraction = match[2]?.length ?? 0
  const exponent = Number(match[3])
  const digits = fraction - exponent
  return digits > 0 ? digits : 0
}

export function currencyOf(code: unknown): { ok: true; code: string } | { ok: false; message: string } {
  if (code == null || code === '') return { ok: false, message: 'Missing currency code' }
  if (typeof code !== 'string' || !/^[A-Z]{3}$/.test(code)) return { ok: false, message: 'Invalid currency code' }
  return { ok: true, code }
}

export function rowErrorCount(errors: readonly SchemaError[], arrayPointer: string): number {
  const rows = new Set<number>()
  const prefix = `${arrayPointer}/`
  for (const error of errors) {
    if (!error.pointer.startsWith(prefix)) continue
    const index = error.pointer.slice(prefix.length).split('/')[0]
    if (index !== undefined && /^[0-9]+$/.test(index)) rows.add(Number(index))
  }
  return rows.size
}

export function rowErrorLabel(count: number): string {
  if (count === 1) return '1 row has errors'
  return `${count} rows have errors`
}
