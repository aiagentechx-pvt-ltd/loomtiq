import { DButton, DCheck, DInput, DSelect } from './antd-parts.js'
import { useEffect, useState } from 'react'
import type { DataSourceColumn, SchemaDataSource } from '@loomtiq/schema-core'
import type { DesignerMessageKey } from './messages.js'
import { setLookupSettings, type LookupSettings } from './mutate.js'
import { isRecord, readOwn } from './tree.js'
import type { DesignerDoc } from './types.js'
import { fieldsOf } from './view.js'

type Text = Record<DesignerMessageKey, string>

export function LookupPanel({
  doc,
  pointer,
  lmtq,
  text,
  dataSources,
  locked,
  apply,
}: {
  doc: DesignerDoc
  pointer: string
  lmtq: Record<string, unknown>
  text: Text
  dataSources: readonly SchemaDataSource[] | undefined
  locked: boolean
  apply: (result: { ok: true; doc: DesignerDoc } | { ok: false; message: string }) => void
}) {
  const sources = dataSources ?? []
  const [filterText, setFilterText] = useState('')
  const [columns, setColumns] = useState<DataSourceColumn[]>([])
  const [columnError, setColumnError] = useState<string | undefined>()
  const [preview, setPreview] = useState<string | undefined>()
  const [previewError, setPreviewError] = useState<string | undefined>()
  const settings = readSettings(lmtq)
  const source = sources.find((item) => item.id === settings.source)
  const visible = sources.filter((item) => {
    const needle = filterText.trim().toLowerCase()
    if (needle === '') return true
    return item.label.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle) || (item.description ?? '').toLowerCase().includes(needle)
  })
  const fieldType = fieldTypeOf(doc, pointer)

  useEffect(() => {
    if (!source) {
      setColumns([])
      return undefined
    }
    let alive = true
    void source
      .listColumns()
      .then((list) => {
        if (!alive) return
        setColumns(list)
        setColumnError(undefined)
      })
      .catch(() => {
        if (!alive) return
        setColumns([])
        setColumnError("Couldn't load columns")
      })
    return () => {
      alive = false
    }
  }, [source])

  function commit(next: LookupSettings) {
    apply(setLookupSettings(doc, pointer, next))
  }

  function write(patch: Partial<LookupSettings>) {
    commit({ ...settings, ...patch })
  }

  const valueChoices = columnChoices(columns, fieldType, settings.valueColumn)
  const labelChoices = columnChoices(columns, undefined, settings.labelColumn)
  const siblings = fieldsOf(doc).filter((field) => field.pointer !== pointer)

  return (
    <fieldset>
      <legend>
        Lookup <span className="lmtq-designer-tag">{text.data}</span> <span className="lmtq-designer-tag">{text.lmtqOnly}</span>
      </legend>
      {sources.length === 0 ? <p className="lmtq-designer-warning">{text.noDataSource}</p> : null}
      <label htmlFor={`${pointer}-source-filter`}>{text.filterSources}</label>
      <DInput
        id={`${pointer}-source-filter`}
        className="lmtq-designer-input"
        value={filterText}
        disabled={locked}
        onChange={(event) => setFilterText(event.target.value)}
      />
      <label htmlFor={`${pointer}-source`}>{text.dataSource}</label>
      <DSelect
        id={`${pointer}-source`}
        className="lmtq-designer-select"
        value={settings.source}
        disabled={locked || sources.length === 0}
        onChange={(event) => {
          const next = sources.find((item) => item.id === event.target.value)
          const key = columns.find((column) => column.key)?.name
          write({
            source: event.target.value,
            valueColumn: next && settings.source !== next.id && key ? key : settings.valueColumn,
          })
        }}
      >
        {visible.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
            {item.description ? ` — ${item.description}` : ''}
          </option>
        ))}
      </DSelect>
      <label htmlFor={`${pointer}-value`}>{text.valueColumn}</label>
      <DSelect
        id={`${pointer}-value`}
        className="lmtq-designer-select"
        value={settings.valueColumn}
        disabled={locked}
        onChange={(event) => write({ valueColumn: event.target.value })}
      >
        {valueChoices.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </DSelect>
      <label htmlFor={`${pointer}-label`}>{text.labelColumn}</label>
      <DSelect
        id={`${pointer}-label`}
        className="lmtq-designer-select"
        value={settings.labelColumn}
        disabled={locked}
        onChange={(event) => write({ labelColumn: event.target.value })}
      >
        {labelChoices.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </DSelect>
      <fieldset>
        <legend>{text.extraColumns}</legend>
        {labelChoices
          .filter((name) => name !== settings.valueColumn && name !== settings.labelColumn)
          .map((name) => (
            <DCheck
              key={name}
              checked={settings.extraColumns.includes(name)}
              disabled={locked || (!settings.extraColumns.includes(name) && settings.extraColumns.length >= 4)}
              onChange={(event) => {
                const extraColumns = event.target.checked
                  ? [...settings.extraColumns, name].slice(0, 4)
                  : settings.extraColumns.filter((item) => item !== name)
                write({ extraColumns })
              }}
            >
              {name}
            </DCheck>
          ))}
      </fieldset>
      <label htmlFor={`${pointer}-page`}>
        {text.dropdownSize} <span className="lmtq-designer-tag">{text.layout}</span>
      </label>
      <DSelect
        id={`${pointer}-page`}
        className="lmtq-designer-select"
        aria-label={text.dropdownSize}
        value={String(settings.pageSize)}
        disabled={locked}
        onChange={(event) => write({ pageSize: event.target.value === '25' ? 25 : event.target.value === '50' ? 50 : 10 })}
      >
        <option value="10">10</option>
        <option value="25">25</option>
        <option value="50">50</option>
      </DSelect>
      <label htmlFor={`${pointer}-depends`}>{text.dependsOn}</label>
      <DSelect
        id={`${pointer}-depends`}
        className="lmtq-designer-select"
        value={settings.filter?.fromPointer ?? ''}
        disabled={locked}
        onChange={(event) => {
          if (event.target.value === '') write({ filter: undefined })
          else write({ filter: { column: settings.filter?.column || labelChoices[0] || 'id', fromPointer: event.target.value } })
        }}
      >
        <option value="">None</option>
        {siblings.map((field) => (
          <option key={field.pointer} value={field.pointer}>
            {field.title}
          </option>
        ))}
      </DSelect>
      {settings.filter ? (
        <>
          <label htmlFor={`${pointer}-filter-column`}>{text.filterColumn}</label>
          <DSelect
            id={`${pointer}-filter-column`}
            className="lmtq-designer-select"
            value={settings.filter.column}
            disabled={locked}
            onChange={(event) => write({ filter: { column: event.target.value, fromPointer: settings.filter?.fromPointer ?? '' } })}
          >
            {labelChoices.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </DSelect>
        </>
      ) : null}
      <DCheck checked={settings.allowFreeText} disabled={locked} onChange={(event) => write({ allowFreeText: event.target.checked })}>
        {text.allowFreeText}
      </DCheck>
      {columnError ? <p className="lmtq-designer-warning">{columnError}</p> : null}
      <DButton
        type="button"
        className="lmtq-designer-button"
        disabled={locked || !source}
        onClick={() => {
          if (!source) return
          const limit = settings.pageSize
          void source
            .search('aaa', [], { limit })
            .then((page) => {
              setPreviewError(undefined)
              setPreview(
                page.rows
                  .map((row) => {
                    const label = row.values[settings.labelColumn]
                    return typeof label === 'string' || typeof label === 'number' ? String(label) : String(row.key)
                  })
                  .join(', '),
              )
            })
            .catch(() => {
              setPreview(undefined)
              setPreviewError("Couldn't load choices")
            })
        }}
      >
        {text.previewSearch}
      </DButton>
      {previewError ? <p className="lmtq-designer-warning">{previewError}</p> : null}
      {preview !== undefined ? <p>{preview}</p> : null}
    </fieldset>
  )
}

function readSettings(lmtq: Record<string, unknown>): LookupSettings & { extraColumns: string[]; pageSize: 10 | 25 | 50; allowFreeText: boolean } {
  const filter = isRecord(lmtq.filter) && typeof lmtq.filter.column === 'string' && typeof lmtq.filter.fromPointer === 'string'
    ? { column: lmtq.filter.column, fromPointer: lmtq.filter.fromPointer }
    : undefined
  const pageSize = lmtq.pageSize === 25 || lmtq.pageSize === 50 ? lmtq.pageSize : 10
  return {
    source: typeof lmtq.source === 'string' ? lmtq.source : '',
    valueColumn: typeof lmtq.valueColumn === 'string' ? lmtq.valueColumn : '',
    labelColumn: typeof lmtq.labelColumn === 'string' ? lmtq.labelColumn : '',
    extraColumns: Array.isArray(lmtq.extraColumns) ? lmtq.extraColumns.filter((item): item is string => typeof item === 'string') : [],
    pageSize,
    filter,
    allowFreeText: lmtq.allowFreeText === true,
  }
}

function fieldTypeOf(doc: DesignerDoc, pointer: string): string | undefined {
  const name = pointer.startsWith('/') ? pointer.slice(1) : pointer
  const properties = doc.dataSchema.properties
  if (!isRecord(properties)) return undefined
  const schema = readOwn(properties, name)
  if (!isRecord(schema) || typeof schema.type !== 'string') return undefined
  return schema.type
}

function columnChoices(columns: readonly DataSourceColumn[], type: string | undefined, current: string): string[] {
  const names = columns
    .filter((column) => type === undefined || column.type === type || (type === 'integer' && column.type === 'number'))
    .map((column) => column.name)
  if (current && !names.includes(current)) names.unshift(current)
  return names
}
