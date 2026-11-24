function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** One broken constraint at a time, plus the original record. Capped so the suite stays bounded. */
export function constraintMutations(schema: unknown, record: unknown): unknown[] {
  const base = isRecord(record) ? { ...record } : record
  const out: unknown[] = [base]
  if (!isRecord(schema) || !isRecord(schema.properties) || !isRecord(record)) return out
  const required = new Set(
    Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === 'string') : [],
  )
  let count = 0
  for (const name of Object.keys(schema.properties)) {
    if (count >= 12) break
    const raw = schema.properties[name]
    if (!isRecord(raw)) continue
    if (typeof raw.minLength === 'number') {
      out.push({ ...record, [name]: 'x'.repeat(Math.max(0, raw.minLength - 1)) })
      count += 1
    }
    if (typeof raw.minimum === 'number') {
      out.push({ ...record, [name]: raw.minimum - 1 })
      count += 1
    }
    if (Array.isArray(raw.enum) && raw.enum.length > 0) {
      out.push({ ...record, [name]: `__not_${String(raw.enum[0])}__` })
      count += 1
    }
    if (required.has(name)) {
      const dropped = { ...record }
      Reflect.deleteProperty(dropped, name)
      out.push(dropped)
      count += 1
    }
    if (raw.type === 'string') {
      out.push({ ...record, [name]: 1 })
      count += 1
    } else if (raw.type === 'number' || raw.type === 'integer') {
      out.push({ ...record, [name]: 'not-a-number' })
      count += 1
    }
    if (typeof raw.pattern === 'string') {
      out.push({ ...record, [name]: '***' })
      count += 1
    }
    if (raw.format === 'email') {
      out.push({ ...record, [name]: 'not-an-email' })
      count += 1
    }
  }
  return out
}
