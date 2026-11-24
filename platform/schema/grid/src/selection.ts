/** Row ids are data. A plain object drops the key "__proto__" (S-6). */
export function selectionRecord(ids: readonly string[]): Record<string, true> {
  const next = Object.create(null) as Record<string, true>
  for (const id of ids) next[id] = true
  return next
}

export function selectedIdsOf(selection: object | null | undefined): string[] {
  if (!selection) return []
  const ids: string[] = []
  for (const id of Object.keys(selection)) {
    if ((selection as Record<string, unknown>)[id]) ids.push(id)
  }
  return ids
}
