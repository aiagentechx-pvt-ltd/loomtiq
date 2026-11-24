import { useEffect, useId, useRef, useState } from 'react'
import { Input } from 'antd'
import { SchemaButton } from './antd-button.js'
import { getByPointer, type SchemaDataSource, type LookupKey, type LookupRow } from '@loomtiq/schema-core'
import type { FieldModel } from './model.js'
import { useLookupSources } from './sources.js'
import { useRecord } from './store.js'
import { controlToken, readPath } from './values.js'

const DEBOUNCE_MS = 250

export function DatasetLookup({
  field,
  pointer,
  record,
  disabled,
  invalid,
}: {
  field: FieldModel
  pointer: string
  record: unknown
  disabled?: boolean
  invalid?: boolean
}) {
  const sources = useLookupSources()
  const { setPointer } = useRecord()
  const lookup = field.lookup
  const source = lookup ? sources?.find((item) => item.id === lookup.source) : undefined
  const listId = useId()
  const stored = readPath(record, pointer)
  const storedKey = stored === undefined || stored === null || stored === '' ? '' : String(stored)
  const dependency = lookup?.filter ? dependencyValue(record, lookup.filter.fromPointer) : undefined
  const blocked = Boolean(lookup?.filter) && dependency === undefined
  const dependencyName = lookup?.filter ? pointerName(lookup.filter.fromPointer) : ''
  const filters = lookup?.filter && dependency !== undefined ? [{ column: lookup.filter.column, op: 'eq' as const, value: dependency }] : []
  const [query, setQuery] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<LookupRow[]>([])
  const [nextCursor, setNextCursor] = useState<string | undefined>()
  const [raisedFloor, setRaisedFloor] = useState(1)
  const [error, setError] = useState(false)
  const [active, setActive] = useState(0)
  const [resolved, setResolved] = useState<string | null | undefined>(undefined)
  const [missing, setMissing] = useState(false)
  const [labelError, setLabelError] = useState(false)
  const [checkError, setCheckError] = useState(false)
  const [mismatch, setMismatch] = useState(false)
  const [retry, setRetry] = useState(0)
  const searchRequest = useRef(0)

  useEffect(() => {
    if (!lookup || !source || storedKey === '') {
      setResolved(undefined)
      return undefined
    }
    const key = typeof stored === 'number' ? stored : storedKey
    let alive = true
    void source
      .getByKey([key], { valueColumn: lookup.valueColumn, columns: columnsOf(lookup) })
      .then((found) => {
        if (!alive) return
        const label = labelOf(found, key, lookup.labelColumn)
        setLabelError(false)
        setMissing(label === undefined)
        setResolved(label === undefined ? null : label)
      })
      .catch(() => {
        if (!alive) return
        setLabelError(true)
        setMissing(false)
        setResolved(undefined)
      })
    return () => {
      alive = false
    }
  }, [lookup, source, stored, storedKey, retry])

  useEffect(() => {
    if (!lookup?.filter || !source || blocked || storedKey === '') {
      setMismatch(false)
      setCheckError(false)
      return undefined
    }
    const controller = new AbortController()
    let alive = true
    void source
      .search(storedKey, filters, { limit: lookup.pageSize }, { columns: columnsOf(lookup), signal: controller.signal })
      .then((page) => {
        if (!alive) return
        setCheckError(false)
        setMismatch(!page.rows.some((row) => String(row.key) === storedKey))
      })
      .catch((reason: unknown) => {
        if (!alive || isAbort(reason)) return
        setMismatch(false)
        setCheckError(true)
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [lookup, source, blocked, storedKey, dependency, retry])

  useEffect(() => {
    if (!lookup || !source || blocked || query === null) return undefined
    const text = query.trim()
    if (text === '' || text.length < floorOf(source, raisedFloor)) {
      setRows([])
      setNextCursor(undefined)
      return undefined
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void load(text, undefined, false, controller.signal)
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, lookup, source, blocked, raisedFloor, dependency, retry])

  async function load(text: string, cursor: string | undefined, append: boolean, signal?: AbortSignal) {
    if (!lookup || !source || text.trim() === '') return
    const current = ++searchRequest.current
    setError(false)
    try {
      const page = await source.search(text, filters, { limit: lookup.pageSize, cursor }, { columns: columnsOf(lookup), signal })
      if (current !== searchRequest.current) return
      if (typeof page.minQueryLength === 'number' && page.minQueryLength > raisedFloor) setRaisedFloor(page.minQueryLength)
      setRows((currentRows) => (append ? [...currentRows, ...page.rows] : page.rows))
      setNextCursor(page.nextCursor)
      setActive(0)
    } catch (reason) {
      if (current !== searchRequest.current || isAbort(reason)) return
      setError(true)
    }
  }

  if (!lookup || !source) return <p className="lmtq-form-error">Lookup not configured</p>
  const activeLookup = lookup

  const typed = query ?? ''
  const shown = query === null ? (typeof resolved === 'string' ? resolved : storedKey) : query
  const loadError = labelError || error || checkError
  const free = activeLookup.allowFreeText && typed.trim() !== ''
  const optionCount = rows.length + (free ? 1 : 0)
  const id = `f${controlToken(pointer)}`
  const described = describedBy(id, field)

  function choose(key: LookupKey, label: string) {
    setPointer(pointer, key)
    setResolved(label)
    setMissing(false)
    setLabelError(false)
    setQuery(null)
    setOpen(false)
    setMismatch(false)
  }

  function onKeyDown(key: string) {
    if (key === 'ArrowDown') {
      setOpen(true)
      setActive((index) => Math.min(index + 1, Math.max(0, optionCount - 1)))
    } else if (key === 'ArrowUp') {
      setActive((index) => Math.max(0, index - 1))
    } else if (key === 'Escape') {
      setOpen(false)
    } else if (key === 'Enter' && open && optionCount > 0) {
      const row = rows[active]
      if (row) choose(row.key, textOf(row, activeLookup.labelColumn))
      else if (free) choose(typed, typed)
    }
  }

  return (
    <div className="lmtq-form-lookup">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && optionCount > 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || field.blocked ? true : undefined}
        aria-describedby={described}
        disabled={disabled || field.disabled || blocked || undefined}
        placeholder={field.placeholder ?? 'Type to search'}
        value={shown}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === 'Escape') {
            if (event.key === 'Enter' && !(open && optionCount > 0)) return
            event.preventDefault()
            onKeyDown(event.key)
          }
        }}
      />
      {blocked ? <p className="lmtq-form-muted">Choose {dependencyName} first</p> : null}
      {query === null && missing ? (
        <span className="lmtq-form-lookup-missing">
          {storedKey} <span className="lmtq-form-warn">not found</span>
        </span>
      ) : null}
      {mismatch && !checkError ? <p className="lmtq-form-warning">No longer matches {dependencyName}</p> : null}
      {loadError ? (
        <p className="lmtq-form-error">
          Couldn't load choices{' '}
          <SchemaButton type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry
          </SchemaButton>
        </p>
      ) : null}
      {open && query !== null && query.trim() === '' ? <p className="lmtq-form-muted">Type to search</p> : null}
      {open && optionCount > 0 ? (
        <ul id={listId} role="listbox" className="lmtq-form-lookup-list">
          {rows.map((row, index) => (
            <li
              key={String(row.key)}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => {
                event.preventDefault()
                choose(row.key, textOf(row, lookup.labelColumn))
              }}
            >
              {optionText(row, activeLookup)}
            </li>
          ))}
          {free ? (
            <li
              id={`${listId}-${rows.length}`}
              role="option"
              aria-selected={active === rows.length}
              onMouseDown={(event) => {
                event.preventDefault()
                choose(typed, typed)
              }}
            >
              Use '{typed}'
            </li>
          ) : null}
        </ul>
      ) : null}
      {open && nextCursor && query !== null && query.trim() !== '' ? (
        <SchemaButton type="button" onClick={() => void load(query.trim(), nextCursor, true)}>
          More results
        </SchemaButton>
      ) : null}
    </div>
  )
}

export function LookupLabel({ field, value }: { field: FieldModel; value: unknown }) {
  const sources = useLookupSources()
  const lookup = field.lookup
  const source = lookup ? sources?.find((item) => item.id === lookup.source) : undefined
  const [text, setText] = useState<string | undefined>()
  const [missing, setMissing] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!lookup || !source || value === undefined || value === null || value === '') {
      setText(undefined)
      setMissing(false)
      setFailed(false)
      return undefined
    }
    const key = typeof value === 'number' ? value : String(value)
    let alive = true
    void source
      .getByKey([key], { valueColumn: lookup.valueColumn, columns: [lookup.labelColumn] })
      .then((rows) => {
        if (!alive) return
        const label = labelOf(rows, key, lookup.labelColumn)
        setFailed(false)
        setMissing(label === undefined)
        setText(label ?? String(key))
      })
      .catch(() => {
        if (!alive) return
        setMissing(false)
        setText(undefined)
        setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [lookup, source, value, retry])
  if (!lookup || !source) return <span>Lookup not configured</span>
  if (value === undefined || value === null || value === '') return <span className="lmtq-form-muted">{'\u2013'}</span>
  if (failed) {
    return (
      <span className="lmtq-form-error">
        Couldn't load choices{' '}
        <SchemaButton type="button" onClick={() => setRetry((count) => count + 1)}>
          Retry
        </SchemaButton>
      </span>
    )
  }
  if (text === undefined) return <span className="lmtq-form-skeleton" aria-hidden="true" />
  if (missing) {
    return (
      <span>
        {text} <span className="lmtq-form-warn">not found</span>
      </span>
    )
  }
  return <span>{text}</span>
}

function columnsOf(lookup: NonNullable<FieldModel['lookup']>): string[] {
  return [lookup.labelColumn, ...lookup.extraColumns]
}

function floorOf(source: SchemaDataSource, raised: number): number {
  const declared = source.minQueryLength
  const base = typeof declared === 'number' && Number.isInteger(declared) && declared >= 1 ? declared : 1
  return Math.max(base, raised)
}

function dependencyValue(record: unknown, pointer: string): string | number | boolean | undefined {
  const hit = getByPointer(record, pointer)
  if (!hit.found) return undefined
  const value = hit.value
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  return undefined
}

function pointerName(pointer: string): string {
  const segment = pointer.split('/').filter((part) => part.length > 0).at(-1) ?? pointer
  return segment.replace(/~1/g, '/').replace(/~0/g, '~')
}

function labelOf(rows: readonly LookupRow[], key: LookupKey, column: string): string | undefined {
  const row = rows.find((item) => String(item.key) === String(key))
  if (!row) return undefined
  const label = row.values[column]
  if (typeof label === 'string' || typeof label === 'number') return String(label)
  return undefined
}

function textOf(row: LookupRow, column: string): string {
  const label = row.values[column]
  if (typeof label === 'string' || typeof label === 'number') return String(label)
  return String(row.key)
}

function optionText(row: LookupRow, lookup: NonNullable<FieldModel['lookup']>): string {
  const parts = [textOf(row, lookup.labelColumn)]
  for (const column of lookup.extraColumns) {
    const value = row.values[column]
    if (typeof value === 'string' || typeof value === 'number') parts.push(String(value))
  }
  return parts.join(' · ')
}

function isAbort(reason: unknown): boolean {
  return reason instanceof DOMException && reason.name === 'AbortError'
}

function describedBy(id: string, field: FieldModel): string | undefined {
  const ids = []
  if (field.help || field.description) ids.push(`${id}-help`)
  if (!field.hideError) ids.push(`${id}-error`)
  return ids.length > 0 ? ids.join(' ') : undefined
}
