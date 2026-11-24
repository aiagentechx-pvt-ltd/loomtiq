import type { SchemaGridProps } from '@loomtiq/schema-grid'

export const dataSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  'x-loomtiq': { version: 1 },
  title: 'Review queue',
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', title: 'Id' },
    poNumber: { type: 'string', title: 'PO' },
    supplier: {
      type: 'string',
      title: 'Supplier',
      enum: ['Northwind Glass', 'Lumen Freight', 'Harbour and Co'],
    },
    total: {
      type: 'string',
      title: 'Total',
      pattern: '^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$',
      'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 },
    },
    orderDate: { type: 'string', title: 'Ordered', format: 'date' },
    extractConfidence: { type: 'number', title: 'Confidence', minimum: 0, maximum: 1 },
    lines: {
      type: 'array',
      title: 'Lines',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { sku: { type: 'string' } },
      },
    },
    region: { type: 'string', title: 'Region' },
    website: { type: 'string', title: 'Website', format: 'uri' },
    items: {
      type: 'array',
      title: 'Items',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          taxes: {
            type: 'array',
            title: 'Taxes',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { name: { type: 'string' } },
            },
          },
        },
      },
    },
  },
} as const

export const layout = {
  schemaVersion: 1,
  kind: 'grid',
  id: 'review-queue',
  rowKey: '/id',
  columns: [
    { id: 'c_sel', pointer: '$select' },
    { id: 'c_po', pointer: '/poNumber', label: 'PO', width: 110, pin: 'left', sortable: true },
    {
      id: 'c_sup',
      pointer: '/supplier',
      label: 'Supplier',
      width: 180,
      display: 'tag',
      tagRules: [
        { match: 'Northwind Glass', tone: 'indigo' },
        { match: 'Lumen Freight', tone: 'teal' },
      ],
      tagFallback: 'auto',
      sortable: true,
      filterable: true,
    },
    { id: 'c_tot', pointer: '/total', label: 'Total', display: 'currency', currency: 'USD', width: 120, sortable: true },
    { id: 'c_date', pointer: '/orderDate', label: 'Ordered', display: 'date', dateStyle: 'medium', sortable: true },
    {
      id: 'c_conf',
      pointer: '/extractConfidence',
      label: 'Confidence',
      display: 'confidence',
      thresholds: { low: 0.7, mid: 0.85 },
      sortable: true,
      filterable: true,
    },
    { id: 'c_lines', pointer: '/lines', label: 'Lines', display: 'count', width: 90 },
    { id: 'c_stat', pointer: '$status', label: 'Status', display: 'badge', width: 120 },
    { id: 'c_age', pointer: '$age', label: 'Age', sortable: true, width: 80 },
    { id: 'c_link', pointer: '/website', label: 'Website', display: 'link', width: 180 },
    { id: 'c_region', pointer: '/region', label: 'Region', display: 'tag', tagFallback: 'auto', width: 120, filterable: true },
    { id: 'c_tax', pointer: '/items/*/taxes', label: 'Taxes', display: 'count', width: 90 },
  ],
  defaultSort: [{ pointer: '$age', dir: 'desc' }],
  pageSize: 50,
  card: { title: 'c_sup', subtitle: 'c_po', fields: ['c_tot', 'c_conf', 'c_stat', 'c_age'] },
} as const

export const virtualColumns = ['$status', '$age'] as const

type QueueRow = Record<string, unknown>

function lines(count: number): { sku: string }[] {
  return Array.from({ length: count }, (_, index) => ({ sku: `SKU-${index + 1}` }))
}

function taxes(count: number): { taxes: { name: string }[] }[] {
  return [{ taxes: Array.from({ length: count }, (_, index) => ({ name: `Tax ${index + 1}` })) }]
}

export const queueRows: QueueRow[] = [
  {
    id: 'r1',
    poNumber: 'PO-10001',
    supplier: 'Northwind Glass',
    total: '1280.50',
    orderDate: '2026-10-28',
    extractConfidence: 0.92,
    lines: lines(3),
    region: 'EMEA',
    website: 'https://example.com/orders/10001',
    items: taxes(2),
    $status: 'open',
    $age: 2,
  },
  {
    id: 'r2',
    poNumber: 'PO-10002',
    supplier: 'Lumen Freight',
    total: '80.00',
    orderDate: '2026-10-01',
    extractConfidence: 0.74,
    lines: lines(1),
    region: 'APAC',
    website: 'https://example.com/orders/10002',
    items: taxes(0),
    $status: 'exception',
    $age: 12,
  },
  {
    id: 'r3',
    poNumber: 'PO-10003',
    supplier: 'Harbour and Co',
    total: '15400.00',
    orderDate: '2026-09-15',
    extractConfidence: 0.41,
    lines: lines(8),
    region: 'Americas',
    website: 'call the supplier',
    items: taxes(4),
    $status: 'open',
    $age: 30,
  },
  {
    id: 'r4',
    poNumber: 'PO-10004',
    supplier: 'Northwind Glass',
    total: '12.25',
    orderDate: '2026-10-28',
    extractConfidence: 0.85,
    lines: lines(0),
    region: 'EMEA',
    website: 'https://example.com/orders/10004',
    items: [],
    $status: 'matched',
    $age: 1,
  },
  {
    id: 'r5',
    poNumber: 'PO-10005',
    supplier: 'Harbour and Co',
    total: '999.99',
    orderDate: '2026-08-02',
    extractConfidence: 1.4,
    lines: lines(2),
    region: 'EMEA',
    website: 'https://example.com/orders/10005',
    items: taxes(1),
    $status: 'exception',
    $age: 40,
  },
]

export const queueProps: SchemaGridProps = {
  dataSchema,
  layout,
  rows: queueRows,
  hasMore: true,
  virtualColumns: [...virtualColumns],
  locale: 'en-GB',
  label: 'Review queue',
  emptyMessage: 'No rows in the queue',
  bulkActions: [{ id: 'approve', label: 'Approve', tone: 'accent', confirm: true, detail: '2 are flagged' }],
  resolveVirtual: (pointer, row) => {
    if (!Object.hasOwn(row, pointer)) return undefined
    const descriptor = Object.getOwnPropertyDescriptor(row, pointer)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return undefined
    return descriptor.value
  },
}

export function perfRows(count: number): QueueRow[] {
  const suppliers = ['Northwind Glass', 'Lumen Freight', 'Harbour and Co']
  const regions = ['EMEA', 'APAC', 'Americas']
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    poNumber: `PO-${String(index).padStart(5, '0')}`,
    supplier: suppliers[index % suppliers.length],
    total: `${index % 1000}.50`,
    orderDate: '2026-10-28',
    extractConfidence: (index % 100) / 100,
    lines: lines(index % 4),
    region: regions[index % regions.length],
    website: 'https://example.com/orders',
    items: taxes(index % 3),
    $status: index % 2 === 0 ? 'open' : 'exception',
    $age: index,
  }))
}
