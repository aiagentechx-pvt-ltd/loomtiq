import { useState } from 'react'
import { SchemaForm } from '@loomtiq/schema-form'
import { HostMarks } from './host-marks.js'
import dataSchema from '../../core/fixtures/po.data-schema.json' with { type: 'json' }
import uiSchema from '../../core/fixtures/po.ui-schema.json' with { type: 'json' }

const record = {
  poNumber: 'PO-10482',
  supplier: 'Northwind Glass',
  status: 'open',
  orderDate: '2026-10-28',
  currency: 'USD',
  extractConfidence: 0.82,
  deliveryMethod: 'courier',
  deliveryAddress: '12 Dock Street',
  lines: [
    { sku: 'GL-220', description: 'Clear sheet', qty: 4, unitPrice: '112.50' },
    { sku: 'GL-221', description: 'Tinted sheet', qty: 2, unitPrice: '19.99' },
  ],
  total: '489.98',
}

export function FormPage() {
  const params = new URLSearchParams(window.location.search)
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
  const mode = params.get('mode') === 'submit' ? 'submit' : 'edit'
  const [message, setMessage] = useState('')
  return (
    <>
      <HostMarks />
      <p id="host-copy" style={{ color: 'rgb(1, 2, 3)', fontSize: '19px' }}>
        Host page copy
      </p>
      {message ? <p>{message}</p> : null}
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema}
        mode={mode}
        value={record}
        before={mode === 'edit' ? record : undefined}
        theme={theme}
        label="Purchase order"
        actions={[{ id: 'reject', label: 'Reject', destructive: true }]}
        onAction={() => setMessage('Armed')}
        onSubmit={() => setMessage('Saved')}
      />
    </>
  )
}
