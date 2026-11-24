import { SchemaForm } from '@loomtiq/schema-form'

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  title: 'Input sheet',
  properties: {
    lines: {
      type: 'array',
      title: 'Lines',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sku: { type: 'string', title: 'SKU' },
          qty: { type: 'number', title: 'Qty', minimum: 1 },
          note: { type: 'string', title: 'Note' },
        },
        required: ['sku', 'qty'],
      },
    },
  },
}

const uiSchema = {
  lines: {
    'ui:loomtiq': { grid: { columns: [{ field: 'sku' }, { field: 'qty' }, { field: 'note' }] } },
  },
}

export function SheetPage() {
  return (
    <SchemaForm
      dataSchema={dataSchema}
      uiSchema={uiSchema}
      mode="submit"
      label="Input sheet"
      value={{ lines: [{ sku: 'OLD', qty: 1, note: 'n' }] }}
    />
  )
}
