import { DatePicker, Select } from 'antd'
import { useMemo, useState } from 'react'
import type { CellRenderer } from '@loomtiq/schema-grid'
import { SchemaGrid } from '@loomtiq/schema-grid'
import dayjs from 'dayjs'
import { perfRows, queueProps } from './fixture.js'

const suppliers = ['Northwind Glass', 'Lumen Freight', 'Harbour and Co']

function popupBody(node: HTMLElement): HTMLElement {
  return node.ownerDocument.body
}

function columnKey(pointer: string): string | undefined {
  if (!pointer.startsWith('/') || pointer.includes('/', 1)) return undefined
  const key = pointer.slice(1)
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined
  return key
}

/** 1,000-row proof that antd Select and DatePicker sit in the virtualized grid and write the row. */
export function EditorsPage() {
  const params = new URLSearchParams(window.location.search)
  const count = Number(params.get('rows') ?? '1000')
  const [rows, setRows] = useState(() => perfRows(Number.isFinite(count) && count > 0 ? count : 1000))
  const [lastId, setLastId] = useState<string | undefined>()
  const renderers = useMemo(() => {
    const write = (id: unknown, pointer: string, value: string) => {
      const key = columnKey(pointer)
      if (!key || typeof id !== 'string') return
      setLastId(id)
      setRows((current) =>
        current.map((row) => {
          if (row.id !== id) return row
          const next = { ...row }
          if (value === '') {
            Reflect.deleteProperty(next, key)
            return next
          }
          next[key] = value
          return next
        }),
      )
    }
    const supplierEditor: CellRenderer = (cell) => (
      <Select
        size="small"
        aria-label={`${cell.column.label} ${String(cell.row.id ?? '')}`}
        value={typeof cell.value === 'string' ? cell.value : undefined}
        options={suppliers.map((name) => ({ value: name, label: name }))}
        popupMatchSelectWidth={false}
        getPopupContainer={popupBody}
        onChange={(value) => write(cell.row.id, cell.column.pointer, value ?? '')}
      />
    )
    supplierEditor.textOf = (value) => (typeof value === 'string' ? value : '')
    const dateEditor: CellRenderer = (cell) => {
      const text = typeof cell.value === 'string' ? cell.value : ''
      const parsed = text ? dayjs(text) : null
      return (
        <DatePicker
          size="small"
          aria-label={`${cell.column.label} ${String(cell.row.id ?? '')}`}
          value={parsed && parsed.isValid() ? parsed : null}
          format="YYYY-MM-DD"
          getPopupContainer={popupBody}
          onChange={(next) => write(cell.row.id, cell.column.pointer, next ? next.format('YYYY-MM-DD') : '')}
        />
      )
    }
    dateEditor.textOf = (value) => (typeof value === 'string' ? value : '')
    return { tag: supplierEditor, date: dateEditor }
  }, [])
  const committed = lastId === undefined ? undefined : rows.find((row) => row.id === lastId)
  const note = committed ? `${String(committed.id)} ${String(committed.supplier ?? '')} ${String(committed.orderDate ?? '')}` : ''
  return (
    <>
      <p role="status" aria-label="Committed row" hidden={note === ''}>
        {note}
      </p>
      <div style={{ height: '640px' }}>
        <SchemaGrid {...queueProps} rows={rows} hasMore={false} label="Editor proof" cellRenderers={renderers} />
      </div>
    </>
  )
}
