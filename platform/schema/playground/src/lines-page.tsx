import { SchemaForm } from '@loomtiq/schema-form'

const count = 130
const lines = Array.from({ length: count }, (_, index) => ({
  sku: `SKU-${index + 1}`,
  qty: index === 120 ? 0 : 1,
}))

const dataSchema = {
  type: 'object',
  title: 'Lines',
  properties: {
    lines: {
      type: 'array',
      title: 'Lines',
      items: {
        type: 'object',
        properties: {
          sku: { type: 'string', title: 'SKU' },
          qty: { type: 'number', title: 'Qty', minimum: 1 },
        },
      },
    },
  },
}

const uiSchema = {
  lines: {
    'ui:options': { addable: false, removable: false, orderable: false },
    'ui:loomtiq': { grid: { columns: [{ field: 'sku' }, { field: 'qty' }] } },
  },
}

export function LinesPage() {
  return (
    <SchemaForm
      dataSchema={dataSchema}
      uiSchema={uiSchema}
      mode="edit"
      label="Lines"
      value={{ lines }}
      before={{ lines }}
    />
  )
}
