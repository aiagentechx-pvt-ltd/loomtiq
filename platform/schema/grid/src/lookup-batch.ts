/** At most 200 keys per getByKey call. */
export function takeLookupBatch<T>(keys: readonly T[]): T[] {
  return keys.slice(0, 200)
}
