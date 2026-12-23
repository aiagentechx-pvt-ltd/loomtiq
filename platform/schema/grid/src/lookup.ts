import { useCallback, useEffect, useRef, useState } from 'react'
import type { SchemaDataSource, LookupKey } from '@loomtiq/schema-core'
import type { ColumnModel } from './columns.js'
import { takeLookupBatch } from './lookup-batch.js'

/** A lookup request failed. This is not a cached miss. */
export const LOOKUP_FAILED = Symbol('lmtq-lookup-failed')

/** No explicit label column, or the data source is missing. Not a successful key. */
export const LOOKUP_UNCONFIGURED = Symbol('lmtq-lookup-unconfigured')

/**
 * Resolves a lookup label only when the column model already names `labelColumn`.
 * Nothing in the layout or the grid props sets that field. A missing source,
 * an unmatched source id, or a missing label column is "not configured".
 * A network error is retried once and is not stored as "not found".
 * The returned function changes only when the columns, the sources or a loaded label change.
 */
export function useLookupText(
  columns: readonly ColumnModel[],
  sources: readonly SchemaDataSource[] | undefined,
): (pointer: string, key: string) => string | null | typeof LOOKUP_FAILED | typeof LOOKUP_UNCONFIGURED | undefined {
  const labels = useRef(new Map<string, string | null>())
  const errors = useRef(new Map<string, true>())
  const attempts = useRef(new Map<string, number>())
  const inflight = useRef(new Set<string>())
  const pending = useRef(new Map<string, Map<string, LookupKey>>())
  const columnsRef = useRef(columns)
  const sourcesRef = useRef(sources)
  const scheduled = useRef(false)
  const alive = useRef(true)
  const [tick, setTick] = useState(0)
  columnsRef.current = columns
  sourcesRef.current = sources
  const previousSources = useRef(sources)
  if (previousSources.current !== sources) {
    previousSources.current = sources
    labels.current = new Map()
    errors.current = new Map()
    attempts.current = new Map()
    inflight.current = new Set()
    pending.current = new Map()
  }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    const groups = pending.current
    if (groups.size === 0) return
    pending.current = new Map()
    for (const [group, bucket] of groups) {
      const parts = group.split('\u0000')
      const sourceId = parts[0] ?? ''
      const valueColumn = parts[1] ?? ''
      const labelColumn = parts[2] ?? ''
      const source = sourcesRef.current?.find((item) => item.id === sourceId)
      const keys = [...bucket.values()]
      for (const key of keys) inflight.current.add(`${sourceId}\u0000${valueColumn}\u0000${String(key)}`)
      if (!source || !valueColumn || !labelColumn) {
        for (const key of keys) rememberFailure(sourceId, valueColumn, key)
        continue
      }
      void resolveGroup(source, valueColumn, labelColumn, keys)
    }

    function rememberFailure(sourceId: string, valueColumn: string, key: LookupKey) {
      const cacheKey = `${sourceId}\u0000${valueColumn}\u0000${String(key)}`
      const attempt = (attempts.current.get(cacheKey) ?? 0) + 1
      attempts.current.set(cacheKey, attempt)
      labels.current.delete(cacheKey)
      inflight.current.delete(cacheKey)
      if (attempt < 2) {
        const group = `${sourceId}\u0000${valueColumn}`
        let next = pending.current.get(group)
        if (!next) {
          next = new Map()
          pending.current.set(group, next)
        }
        next.set(String(key), key)
        return
      }
      errors.current.set(cacheKey, true)
    }

    async function resolveGroup(source: SchemaDataSource, valueColumn: string, labelColumn: string, keys: LookupKey[]) {
      const columnName = labelColumn
      const rest = [...keys]
      while (rest.length > 0) {
        const batch = takeLookupBatch(rest)
        rest.splice(0, batch.length)
        try {
          const rows = await source.getByKey(batch, { valueColumn, columns: [columnName] })
          if (!alive.current) return
          const byKey = new Map(rows.map((row) => [String(row.key), row]))
          for (const key of batch) {
            const cacheKey = `${source.id}\u0000${valueColumn}\u0000${String(key)}`
            const found = byKey.get(String(key))
            const label = found ? found.values[columnName] : undefined
            const text = typeof label === 'string' || typeof label === 'number' ? String(label) : null
            labels.current.set(cacheKey, text)
            errors.current.delete(cacheKey)
            inflight.current.delete(cacheKey)
          }
          setTick((value) => value + 1)
        } catch {
          if (!alive.current) return
          for (const key of batch) rememberFailure(source.id, valueColumn, key)
          setTick((value) => value + 1)
        }
      }
    }
  }, [tick])

  return useCallback((pointer: string, key: string) => {
    const model = columnsRef.current.find((column) => column.pointer === pointer && column.lookup)
    if (!model?.lookup?.labelColumn) return LOOKUP_UNCONFIGURED
    const sourcesNow = sourcesRef.current
    if (!sourcesNow || sourcesNow.length === 0) return LOOKUP_UNCONFIGURED
    const source = sourcesNow.find((item) => item.id === model.lookup?.source)
    if (!source) return LOOKUP_UNCONFIGURED
    const cacheKey = `${model.lookup.source}\u0000${model.lookup.valueColumn}\u0000${key}`
    if (labels.current.has(cacheKey)) return labels.current.get(cacheKey) ?? null
    if (errors.current.has(cacheKey)) return LOOKUP_FAILED
    if (inflight.current.has(cacheKey)) return undefined
    const group = `${model.lookup.source}\u0000${model.lookup.valueColumn}\u0000${model.lookup.labelColumn}`
    let bucket = pending.current.get(group)
    if (!bucket) {
      bucket = new Map()
      pending.current.set(group, bucket)
    }
    if (!bucket.has(key)) {
      bucket.set(key, key)
      if (!scheduled.current) {
        scheduled.current = true
        queueMicrotask(() => {
          scheduled.current = false
          setTick((value) => value + 1)
        })
      }
    }
    return undefined
  }, [columns, sources, tick])
}
