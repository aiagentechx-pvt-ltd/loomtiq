import { useMemo, useState } from 'react'
import { SchemaForm } from '@loomtiq/schema-form'
import { SchemaGrid } from '@loomtiq/schema-grid'
import { supplierSource } from './memory-source.js'

const dataSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  'x-loomtiq': { version: 1 },
  type: 'object',
  title: 'Supplier lookup',
  additionalProperties: false,
  properties: {
    supplierId: {
      type: 'string',
      title: 'Supplier',
      'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'code' } },
    },
  },
}

const uiSchema = {
  'ui:order': ['supplierId'],
  'ui:loomtiq': {
    version: 1,
    sections: [{ id: 's', title: 'Supplier', columns: 1, fields: ['/supplierId'] }],
  },
  supplierId: {
    'ui:placeholder': 'Search suppliers',
    'ui:loomtiq': {
      widget: 'dataset-lookup',
      source: 'suppliers',
      valueColumn: 'code',
      labelColumn: 'name',
      extraColumns: ['city'],
      pageSize: 10,
    },
  },
}

const gridSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    supplierId: {
      type: 'string',
      title: 'Supplier',
      'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'code' } },
    },
  },
}

const layout = {
  schemaVersion: 1,
  kind: 'grid',
  id: 'suppliers',
  rowKey: '/id',
  columns: [{ id: 'c_sup', pointer: '/supplierId', label: 'Supplier', display: 'lookup', labelColumn: 'name' }],
}

const rows = [
  { id: '1', supplierId: 'NWG-001' },
  { id: '2', supplierId: 'MISSING' },
]

export function LookupPage() {
  const [label, setLabel] = useState('Northwind Glass')
  const [stored, setStored] = useState('')
  const sources = useMemo(() => [supplierSource(label)], [label])
  return (
    <>
      <p>Stored key: {stored}</p>
      <button type="button" onClick={() => setLabel('Northwind Renamed')}>
        Rename label
      </button>
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema}
        mode="submit"
        dataSources={sources}
        label="Supplier lookup"
        onChange={(record) => {
          const value = record && typeof record === 'object' && 'supplierId' in record ? record.supplierId : undefined
          setStored(typeof value === 'string' ? value : '')
        }}
      />
      <SchemaGrid dataSchema={gridSchema} layout={layout} rows={rows} dataSources={sources} label="Supplier grid" />
    </>
  )
}
