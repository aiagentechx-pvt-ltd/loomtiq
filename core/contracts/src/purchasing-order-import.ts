import { z } from 'zod';
import {
  code,
  commandId,
  inventoryCommandLimits,
  inventoryCommandMessages,
  linesOf,
  positiveQuantity,
} from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { currencyCode, unitPriceSchema } from './money';
import {
  missingValueSchemaOf,
  packingListDateFormats,
  packingListFileFormats,
  packingListIssueSchema,
  packingListRowOutcomes,
} from './purchasing-import';
import { documentSourceSchema } from './purchasing-read';

export const orderImportLimits = {
  fileBytesMax: 2_000_000,
  rowsMax: 2_000,
  ordersMax: 100,
} as const;

/** One row is one order line. There is no variant column. */
export const orderImportFields = [
  'orderNumber',
  'orderDate',
  'supplierCode',
  'currency',
  'itemCode',
  'quantity',
  'unit',
  'expectedDate',
  'unitPrice',
  'lineNote',
] as const;
export const orderImportRequiredFields = [
  'orderNumber',
  'orderDate',
  'supplierCode',
  'itemCode',
  'quantity',
  'unit',
] as const;
export const orderImportTemplateHeaders = {
  orderNumber: 'Order number',
  orderDate: 'Order date',
  supplierCode: 'Supplier',
  currency: 'Currency',
  itemCode: 'Item code',
  quantity: 'Quantity',
  unit: 'Unit',
  expectedDate: 'Expected date',
  unitPrice: 'Unit price',
  lineNote: 'Line note',
} as const satisfies Record<(typeof orderImportFields)[number], string>;

/** The system key of orders entered in loomtiq itself (the server sets it; an import never may). */
export const ownOrderSystemKey = 'loomtiq';
const importedSystemKey = code.refine((key) => key !== ownOrderSystemKey, {
  message: 'The system key loomtiq is reserved for orders entered here.',
});
const importedSource = documentSourceSchema.extend({ systemKey: importedSystemKey });

export const purchaseOrderImportSchema = z.object({
  /** The uploader names the system the file came from, such as `oms`. */
  sourceSystemKey: importedSystemKey,
  fileFormat: z.enum(packingListFileFormats),
  decimalSeparator: z.enum(['.', ',']),
  dateFormat: z.enum(packingListDateFormats),
});

export const orderImportOrderOutcomes = ['new', 'already_arrived', 'refused'] as const;
export const orderImportCommitOutcomes = ['created', 'replayed', 'refused'] as const;

export const orderImportRowSchema = z.object({
  rowNumber: z.number().int().min(1),
  orderNumber: z.string().nullable(),
  itemCode: z.string().nullable(),
  quantity: quantitySchema.nullable(),
  outcome: z.enum(packingListRowOutcomes),
  issues: z.array(packingListIssueSchema),
});
export const orderImportOrderSchema = z.object({
  orderNumber: z.string(),
  /** Null when the supplier code matches no supplier. */
  supplier: z.object({ id: z.uuid(), code: z.string(), name: z.string() }).nullable(),
  orderDate: z.iso.date().nullable(),
  lineCount: z.number().int().min(1),
  outcome: z.enum(orderImportOrderOutcomes),
  /** The order of this source that already arrived, or null. */
  existingOrder: z.object({ id: z.uuid(), number: z.string().nullable() }).nullable(),
});
/** The optional order fields the preview names; `currency` only where a price needs it. */
export const orderImportNoticeFields = ['unitPrice', 'currency', 'expectedDate'] as const;
export const purchaseOrderImportPreviewSchema = z.object({
  headers: z.array(z.string()),
  rows: z.array(orderImportRowSchema),
  missingValues: z.array(missingValueSchemaOf(orderImportNoticeFields)),
  /** Headings of the file that the import does not read. A notice for the person, never a refusal. */
  unusedHeadings: z.array(z.string()),
  orders: z.array(orderImportOrderSchema),
  readyCount: z.number().int().min(0),
  refusedCount: z.number().int().min(0),
  newOrderCount: z.number().int().min(0),
  alreadyArrivedCount: z.number().int().min(0),
});

const note = z
  .string()
  .max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong)
  .nullable()
  .default(null);

const importedLine = z.object({
  itemId: z.uuid(),
  orderedQuantity: positiveQuantity,
  expectedDate: z.iso.date().nullable(),
  unitPrice: unitPriceSchema.nullable().default(null),
  note,
});
/** One order of the file; the commit sends one of these per order, each with an id derived from its source. */
export const importPurchaseOrderSchema = z.object({
  commandId,
  supplierId: z.uuid(),
  orderDate: z.iso.date(),
  currency: currencyCode.nullable().default(null),
  note,
  source: importedSource,
  lines: linesOf(importedLine),
});
export const importPurchaseOrderResultSchema = z.object({
  commandId,
  purchaseOrderId: z.uuid(),
  number: z.string(),
});

export const orderImportCommitResultSchema = z.object({
  orders: z.array(
    z.object({
      orderNumber: z.string(),
      outcome: z.enum(orderImportCommitOutcomes),
      purchaseOrderId: z.uuid().nullable(),
      number: z.string().nullable(),
      /** Why the order was refused, or null. */
      issue: packingListIssueSchema.nullable(),
    }),
  ),
});

export const orderImportErrors = {
  headerDiffers: {
    code: 'order_header_differs',
    message: 'The rows of one order must share the supplier, order date and currency.',
  },
  alreadyArrived: {
    code: 'purchase_order_already_arrived',
    message: 'An order with this number from this system has already arrived.',
  },
  supplierUnknown: {
    code: 'supplier_unknown',
    message: 'No supplier has this code.',
  },
  itemUnknown: {
    code: 'item_unknown',
    message: 'No item has this code.',
  },
  columnMissing: {
    code: 'column_missing',
    message: 'A required field has no column in the file.',
  },
  rowsRefused: {
    code: 'order_rows_refused',
    message: 'Some rows are refused. Fix them and upload again.',
  },
  fileTooLarge: {
    code: 'order_file_too_large',
    message: 'The file is larger than the import allows.',
  },
  fileUnreadable: {
    code: 'order_file_unreadable',
    message: 'The file could not be read as a spreadsheet.',
  },
  tooManyOrders: {
    code: 'too_many_orders',
    message: 'The file holds more orders than one import allows.',
  },
  sourceSystemReserved: {
    code: 'source_system_reserved',
    message: 'The system key loomtiq is reserved for orders entered here.',
  },
} as const;

export const orderImportPaths = {
  template: '/v1/purchasing/purchase-orders/import/template',
  preview: '/v1/purchasing/purchase-orders/import/preview',
  commit: '/v1/purchasing/purchase-orders/import',
} as const;

export type PurchaseOrderImport = z.infer<typeof purchaseOrderImportSchema>;
export type OrderImportRow = z.infer<typeof orderImportRowSchema>;
export type OrderImportOrder = z.infer<typeof orderImportOrderSchema>;
export type PurchaseOrderImportPreview = z.infer<typeof purchaseOrderImportPreviewSchema>;
export type ImportPurchaseOrderInput = z.infer<typeof importPurchaseOrderSchema>;
export type ImportPurchaseOrderResult = z.infer<typeof importPurchaseOrderResultSchema>;
export type OrderImportCommitResult = z.infer<typeof orderImportCommitResultSchema>;
