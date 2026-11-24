import { useState } from 'react'
import { SchemaGrid, type RowResult } from '@loomtiq/schema-grid'

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  'x-loomtiq': { version: 1 },
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    title: { type: 'string', title: 'Title' },
  },
}

const layout = {
  schemaVersion: 1,
  kind: 'grid',
  id: 'rows',
  rowKey: '/id',
  columns: [{ id: 'c_title', pointer: '/title', label: 'Title' }],
}

export function RowsPage() {
  const params = new URLSearchParams(window.location.search)
  const count = Number(params.get('count') ?? '4')
  const controlled = params.get('controlled') === '1'
  const rows = Array.from({ length: Number.isInteger(count) && count > 0 ? count : 4 }, (_, index) => ({
    id: `r${index}`,
    title: `Row ${index}`,
  }))
  const [expanded, setExpanded] = useState<string[]>([])
  const [results, setResults] = useState<RowResult[]>([])
  const [log, setLog] = useState('')
  return (
    <>
      <p id="host-copy" style={{ color: 'rgb(1, 2, 3)' }}>
        Host page copy
      </p>
      <p id="action-log">{log}</p>
      <div style={{ height: '640px' }}>
        <SchemaGrid
          label="Row features"
          dataSchema={schema}
          layout={layout}
          rows={rows}
          rowActions={(row) => {
            const blocked = row.title === 'Row 1'
            return [
              blocked
                ? { id: 'approve', label: 'Approve', tone: 'accent', disabled: true, reason: 'Needs a reviewer' }
                : { id: 'approve', label: 'Approve', tone: 'accent' },
              { id: 'reject', label: 'Reject', tone: 'danger', confirm: 'Reject this row?' },
            ]
          }}
          onRowAction={({ id, rowId }) => {
            setLog(`${id}:${rowId}`)
            if (id === 'reject') setResults([{ id: rowId, ok: false, error: 'Rejected by host' }])
          }}
          rowResults={results}
          renderRowDetail={(_row, id) => (
            <div className="host-row-detail" style={{ height: 180 }}>
              Detail {id}
            </div>
          )}
          expandedIds={controlled ? expanded : undefined}
          onExpandedChange={controlled ? setExpanded : undefined}
        />
      </div>
    </>
  )
}
