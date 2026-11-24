import { useState } from 'react'
import { SchemaForm, type LineCommit } from '@loomtiq/schema-form'

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  title: 'Line commit',
  properties: {
    lines: {
      type: 'array',
      title: 'Lines',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', title: 'Id' },
          version: { type: 'number', title: 'Version' },
          batch_no: { type: 'string', title: 'Batch' },
          qty: { type: 'number', title: 'Qty' },
        },
      },
    },
  },
}

const uiSchema = {
  lines: {
    'ui:loomtiq': {
      lines: { rowKey: '/id', rowVersion: '/version' },
      grid: { columns: [{ field: 'batch_no' }, { field: 'qty' }, { field: 'version' }] },
    },
  },
}

const record = {
  lines: [
    { id: 'a', version: 1, batch_no: 'S1', qty: 1 },
    { id: 'b', version: 1, batch_no: 'S2', qty: 2 },
  ],
}

export function LineCommitPage() {
  const [activated, setActivated] = useState('')
  async function onLineCommit(commit: LineCommit) {
    if (commit.value.batch_no === 'BAD') {
      return {
        ok: false as const,
        message: 'Batch was refused',
        errors: [
          {
            pointer: `${commit.pointer}/${commit.index}/batch_no`,
            keyword: 'conflict',
            message: 'Batch is taken',
            params: {},
          },
        ],
      }
    }
    const version = typeof commit.rowVersion === 'number' ? commit.rowVersion + 1 : 1
    return { ok: true as const, row: { ...commit.value, version } }
  }
  return (
    <>
      <p id="note-activation">{activated}</p>
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema}
        label="Line commit"
        value={record}
        onLineCommit={onLineCommit}
        annotations={[
          { pointer: '/lines/0/batch_no', text: 'Check the mill', tone: 'warn', source: 'Lab', ref: { jump: 'batch-desk' } },
          { pointer: '/lines/1/qty', text: 'Qty is short', tone: 'error' },
        ]}
        onAnnotationActivate={(note) => setActivated(note.text)}
      />
    </>
  )
}
