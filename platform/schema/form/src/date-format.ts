/** Date text. No package imports: the timezone probe loads this file before `dist` exists. */
export function formatDateValue(value: unknown, style: 'medium' | 'iso' | 'dmy'): string {
  const empty = '\u2013'
  if (typeof value !== 'string' || value.length === 0) return empty
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (dateOnly) {
    const year = dateOnly[1] ?? ''
    const month = dateOnly[2] ?? ''
    const day = dateOnly[3] ?? ''
    if (style === 'iso') return `${year}-${month}-${day}`
    if (style === 'dmy') return `${day}/${month}/${year}`
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))),
    )
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  if (style === 'iso') return value
  if (style === 'dmy') {
    const day = String(parsed.getDate()).padStart(2, '0')
    const month = String(parsed.getMonth() + 1).padStart(2, '0')
    return `${day}/${month}/${parsed.getFullYear()}`
  }
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(parsed)
}
