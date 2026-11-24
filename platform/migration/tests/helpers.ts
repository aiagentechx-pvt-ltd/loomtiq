import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  parseCsv,
  type ImportFileSpec,
  type MappingDefinition,
  type TargetField,
  type ValidationSpec,
} from '../src';

export const TENANT = 'demo-textiles';

export const fixture = (name: string): Buffer => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

export const itemTable = (name = 'items.csv') => parseCsv(fixture(name));

export const isoSpec: ImportFileSpec = { dateFormat: 'YYYY-MM-DD', decimalSeparator: '.' };

export const itemFields: TargetField[] = [
  { name: 'itemCode', type: 'text', required: true },
  { name: 'itemName', type: 'text', required: true },
  { name: 'status', type: 'text', required: true },
  { name: 'unitPrice', type: 'decimal', scale: 2 },
  { name: 'openingQty', type: 'decimal', scale: 3 },
  { name: 'openingDate', type: 'date' },
  { name: 'warehouse', type: 'text', required: true },
];

export const itemMapping: MappingDefinition = {
  sourceSystem: 'legacy-stock',
  entity: 'item',
  columns: [
    { source: 'Item Code', target: 'itemCode' },
    { source: 'Item Name', target: 'itemName' },
    { source: 'Status', target: 'status', translations: { A: 'active', I: 'inactive' } },
    { source: 'Unit Price', target: 'unitPrice' },
    { source: 'Opening Qty', target: 'openingQty' },
    { source: 'Opening Date', target: 'openingDate' },
    { source: 'Warehouse', target: 'warehouse' },
  ],
};

export const itemValidation: ValidationSpec = {
  schema: z.object({
    itemCode: z.string().min(1),
    itemName: z.string().min(1),
    status: z.enum(['active', 'inactive']),
    unitPrice: z.string().optional(),
    openingQty: z.string().optional(),
    openingDate: z.string().optional(),
    warehouse: z.string().min(1),
  }),
  keyOf: (v) => (typeof v['itemCode'] === 'string' ? v['itemCode'] : undefined),
  references: [{ field: 'warehouse', entity: 'warehouse' }],
};
