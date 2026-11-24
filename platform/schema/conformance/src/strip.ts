/** Drop the x-loomtiq and ui:loomtiq extension objects. Plain rjsf must not see them change the markup. */
export function stripExtensions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripExtensions(item))
  if (value === null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (key === 'x-loomtiq' || key === 'ui:loomtiq') continue
    const child = Object.getOwnPropertyDescriptor(value, key)?.value
    out[key] = stripExtensions(child)
  }
  return out
}
