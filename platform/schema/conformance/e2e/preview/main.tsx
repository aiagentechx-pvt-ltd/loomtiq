import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import Form from '@rjsf/core'
import validator from '@rjsf/validator-ajv8'
import { addField, blankDocument } from '../../../designer/src/index.ts'
import { browserErrors } from '../../../form/src/browser-errors.ts'
import { paritySets } from '../../../core/test/support/parity-sets.ts'
import invoiceRecord from '../../../core/fixtures/invoice.record.json'
import invoiceSchema from '../../../core/fixtures/invoice.data-schema.json'
import invoiceUi from '../../../core/fixtures/invoice.ui-schema.json'
import lookupRecord from '../../../core/fixtures/lookup.record.json'
import lookupSchema from '../../../core/fixtures/lookup.data-schema.json'
import lookupUi from '../../../core/fixtures/lookup.ui-schema.json'
import settingsRecord from '../../../core/fixtures/settings.record.json'
import settingsSchema from '../../../core/fixtures/settings.data-schema.json'
import settingsUi from '../../../core/fixtures/settings.ui-schema.json'
import poSchema from '../../../core/fixtures/po.data-schema.json'
import poUi from '../../../core/fixtures/po.ui-schema.json'

const poRecord = {
  poNumber: 'PO-10482',
  supplier: 'Northwind',
  status: 'open',
  orderDate: '2026-10-28',
  currency: 'USD',
  extractConfidence: 0.82,
  deliveryMethod: 'courier',
  deliveryAddress: '12 Dock Street',
  lines: [
    { sku: 'GL-220', description: 'Clear', qty: 4, unitPrice: '112.50' },
    { sku: 'GL-221', description: 'Tinted', qty: 2, unitPrice: '19.99' },
  ],
  total: '489.98',
}

const designed = addField(blankDocument(), { type: 'text', name: 'city', title: 'City' })
if (!designed.ok) throw new Error(designed.message)

const fixtures = [
  { name: 'designer output', schema: designed.doc.dataSchema, ui: designed.doc.uiSchema, record: { city: 'sample' } },
  { name: 'purchase order', schema: poSchema, ui: poUi, record: poRecord },
  { name: 'invoice', schema: invoiceSchema, ui: invoiceUi, record: invoiceRecord },
  { name: 'settings', schema: settingsSchema, ui: settingsUi, record: settingsRecord },
  { name: 'lookup', schema: lookupSchema, ui: lookupUi, record: lookupRecord },
]

const root = document.getElementById('root')
if (root) {
  const parity = document.createElement('pre')
  parity.id = 'lmtq-parity'
  parity.hidden = true
  root.before(parity)
  void publishParity(parity)
  createRoot(root).render(
    createElement(
      'div',
      null,
      fixtures.map((fixture) =>
        createElement(
          'section',
          { key: fixture.name, 'aria-label': fixture.name },
          createElement(Form, {
            schema: fixture.schema as never,
            uiSchema: fixture.ui as never,
            formData: fixture.record as never,
            validator,
          }),
        ),
      ),
    ),
  )
}

async function publishParity(node: HTMLElement): Promise<void> {
  const results: { name: string; errors: unknown }[] = []
  for (const set of paritySets()) {
    for (const row of set.records) {
      const errors = await browserErrors({
        dataSchema: set.dataSchema,
        uiSchema: set.uiSchema,
        record: row.record,
        mode: row.mode,
        before: row.before,
      })
      results.push({ name: set.name, errors })
    }
  }
  ;(window as unknown as { __lmtqParity?: string }).__lmtqParity = JSON.stringify(results)
  node.dataset.ready = 'true'
}
