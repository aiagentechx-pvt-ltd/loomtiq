const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/

/** datetime-local value -> UTC date-time that draft-07 `format: date-time` accepts. */
export function localDateTimeToOffset(local: string): string {
  if (!LOCAL.test(local)) return local
  const date = new Date(local)
  if (Number.isNaN(date.getTime())) return local
  return date.toISOString()
}

/** Stored date-time -> the viewer's local datetime-local value. */
export function offsetDateTimeToLocal(value: string): string {
  if (LOCAL.test(value)) return value.slice(0, 16)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function isDateTimeWidget(widget: string): boolean {
  return widget === 'datetime' || widget === 'date-time' || widget === 'alt-datetime'
}
