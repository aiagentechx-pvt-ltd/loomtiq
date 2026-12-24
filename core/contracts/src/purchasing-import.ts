import { z } from 'zod';
import { commandId, reference } from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { expectedReceiptStatuses, unitDecimalsSchema } from './purchasing-read';

export const packingListLimits = {
  fileBytesMax: 2_000_000,
  rowsMax: 5_000,
  headerLength: 100,
} as const;

/** One row is one package. */
export const packingListFields = [
  'supplierDocumentNumber',
  'purchaseOrderNumber',
  'purchaseOrderLineNumber',
  'itemCode',
  'packageNumber',
  'packageType',
  'lotCode',
  'quantity',
  'unit',
  'netWeight',
  'grossWeight',
  'weightUnit',
] as const;
export const packingListRequiredFields = [
  'supplierDocumentNumber',
  'purchaseOrderNumber',
  'itemCode',
  'packageNumber',
  'packageType',
  'quantity',
  'unit',
] as const;
/** Neutral template headers. The edition's attribute columns come from the pack's package types. */
export const packingListTemplateHeaders = {
  supplierDocumentNumber: 'Supplier document number',
  purchaseOrderNumber: 'Purchase order',
  purchaseOrderLineNumber: 'Order line',
  itemCode: 'Item code',
  packageNumber: 'Package number',
  packageType: 'Package type',
  lotCode: 'Lot',
  quantity: 'Quantity',
  unit: 'Unit',
  netWeight: 'Net weight',
  grossWeight: 'Gross weight',
  weightUnit: 'Weight unit',
} as const satisfies Record<(typeof packingListFields)[number], string>;
/** The words a yes/no attribute cell holds in the template. */
export const packingListTemplateBooleanWords = { yes: 'Yes', no: 'No' } as const;
export const packingListFileFormats = ['xlsx', 'csv'] as const;
/** The import toolkit's date formats (platform/migration DateFormat); for date attributes and the document date. */
export const packingListDateFormats = [
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'DD-MM-YYYY',
  'DD.MM.YYYY',
] as const;

const header = z.string().min(1).max(packingListLimits.headerLength);
export const packingListMappingSchema = z.object({
  // Keys written out so the schema needs no cast (R14).
  fields: z.object({
    supplierDocumentNumber: header.optional(),
    purchaseOrderNumber: header.optional(),
    purchaseOrderLineNumber: header.optional(),
    itemCode: header.optional(),
    packageNumber: header.optional(),
    packageType: header.optional(),
    lotCode: header.optional(),
    quantity: header.optional(),
    unit: header.optional(),
    netWeight: header.optional(),
    grossWeight: header.optional(),
    weightUnit: header.optional(),
  }),
  /** Pack attribute code to the file's header. */
  attributes: z.record(z.string().min(1), header),
});

export const packingListImportSchema = z.object({
  supplierId: z.uuid(),
  expectedArrivalDate: z.iso.date(),
  vehicleRef: reference.nullable(),
  fileFormat: z.enum(packingListFileFormats),
  decimalSeparator: z.enum(['.', ',']),
  dateFormat: z.enum(packingListDateFormats),
  mapping: packingListMappingSchema,
  /** A voided expected receipt of this supplier and document that this file corrects (ADR-0025 §6). */
  replaces: z.uuid().nullable().default(null),
});

export const packingListTemplateQuerySchema = z.object({ supplierId: z.uuid() });

/** No row is ever rounded or converted (Q13). */
export const packingListRowOutcomes = ['ready', 'refused'] as const;
export const packingListIssueSchema = z.object({
  code: z.string(),
  /** A field, an attribute code, or null for the whole row. */
  field: z.string().nullable(),
  message: z.string(),
  /** The value as it was in the file. */
  value: z.string().nullable(),
});
export const packingListRowSchema = z.object({
  rowNumber: z.number().int().min(1),
  packageNumber: z.string().nullable(),
  purchaseOrderNumber: z.string().nullable(),
  purchaseOrderLineNumber: z.number().int().min(1).nullable(),
  itemCode: z.string().nullable(),
  /** The open order line the row matched, or null. */
  purchaseOrderLineId: z.uuid().nullable(),
  quantity: quantitySchema.nullable(),
  unitDecimals: unitDecimalsSchema.nullable(),
  outcome: z.enum(packingListRowOutcomes),
  issues: z.array(packingListIssueSchema),
});
/** The rows that give no value for one optional field. A notice for the person, never a refusal. */
export const missingValueSchemaOf = <const Fields extends readonly [string, ...string[]]>(
  fields: Fields,
) =>
  z.object({
    field: z.enum(fields),
    rowNumbers: z.array(z.number().int().min(1)).min(1),
  });
/** The optional packing list fields whose empty cells the preview names. */
export const packingListNoticeFields = ['netWeight', 'grossWeight'] as const;
export const packingListPreviewSchema = z.object({
  /** Null when the rows carry none or more than one. */
  supplierDocumentNumber: z.string().nullable(),
  /** The document's own date from the header block, or null when the file gives none or one that cannot be read. */
  supplierDocumentDate: z.iso.date().nullable(),
  /** Derived from the branch, supplier, document number, its year and `replaces`; the commit sends it back. */
  commandId: commandId.nullable(),
  /** A live expected receipt of this supplier that already carries this document number in its year. */
  liveReceipt: z
    .object({
      id: z.uuid(),
      number: z.string().nullable(),
      status: z.enum(expectedReceiptStatuses),
    })
    .nullable(),
  headers: z.array(z.string()),
  mapping: packingListMappingSchema,
  suggestedMapping: packingListMappingSchema.nullable(),
  rows: z.array(packingListRowSchema),
  missingValues: z.array(missingValueSchemaOf(packingListNoticeFields)),
  /**
   * Headers of the file that the import does not read. A notice for the person, never a refusal.
   * Empty while the mapping is incomplete, because the columns are not settled yet.
   */
  unusedHeaders: z.array(z.string()),
  readyCount: z.number().int().min(0),
  refusedCount: z.number().int().min(0),
  /** What the expected receipt would hold: each line is the exact sum of its packages. */
  lines: z.array(
    z.object({
      purchaseOrderLineId: z.uuid(),
      purchaseOrderNumber: z.string(),
      lineNumber: z.number().int().min(1),
      quantity: quantitySchema,
      packageCount: z.number().int().min(1),
      openQuantity: quantitySchema,
      /** Declared for this line by other live expected receipts (PUR-T08f). */
      alreadyDeclared: quantitySchema,
    }),
  ),
});
export const commitPackingListSchema = packingListImportSchema.extend({ commandId });
export const packingListCommitResultSchema = z.object({
  commandId,
  expectedReceiptId: z.uuid(),
  number: z.string(),
});

export const packingListErrors = {
  documentMissing: {
    code: 'packing_list_document_missing',
    message: 'Every row needs the supplier document number.',
  },
  documentDateInvalid: {
    code: 'packing_list_document_date_invalid',
    message: 'The document date is not a date in the chosen format.',
  },
  documentsDiffer: {
    code: 'packing_list_documents_differ',
    message: 'A file holds one packing list, but the rows name more than one document number.',
  },
  lineNotOpen: {
    code: 'packing_list_line_not_open',
    message: 'No open line of this supplier matches this purchase order and item.',
  },
  lineAmbiguous: {
    code: 'packing_list_line_ambiguous',
    message:
      'More than one open line of this purchase order has this item. Give the order line number.',
  },
  itemMismatch: {
    code: 'packing_list_item_mismatch',
    message: 'The order line holds another item.',
  },
  weightUnitMissing: {
    code: 'packing_list_weight_unit_missing',
    message: 'A weight needs its weight unit.',
  },
  mappingIncomplete: {
    code: 'packing_list_mapping_incomplete',
    message: 'A required field has no column in the file.',
  },
  rowsRefused: {
    code: 'packing_list_rows_refused',
    message: 'Some rows are refused. Fix them and upload again.',
  },
  fileTooLarge: {
    code: 'packing_list_file_too_large',
    message: 'The file is larger than the import allows.',
  },
  fileUnreadable: {
    code: 'packing_list_file_unreadable',
    message: 'The file could not be read as a spreadsheet.',
  },
  documentInUse: {
    code: 'supplier_document_in_use',
    message:
      'A live expected receipt of this supplier already carries this document number. Void it to replace it.',
  },
  replacesInvalid: {
    code: 'replaces_invalid',
    message:
      'The receipt it replaces must be a voided receipt of the same supplier and document number.',
  },
} as const;

export const purchasingImportPaths = {
  packingListTemplate: '/v1/purchasing/packing-lists/template',
  packingListPreview: '/v1/purchasing/packing-lists/preview',
  packingList: '/v1/purchasing/packing-lists',
} as const;

export type PackingListImport = z.infer<typeof packingListImportSchema>;
export type PackingListMapping = z.infer<typeof packingListMappingSchema>;
export type PackingListPreview = z.infer<typeof packingListPreviewSchema>;
export type PackingListRow = z.infer<typeof packingListRowSchema>;
export type CommitPackingListInput = z.infer<typeof commitPackingListSchema>;
export type PackingListCommitResult = z.infer<typeof packingListCommitResultSchema>;
export type PackingListTemplateQuery = z.infer<typeof packingListTemplateQuerySchema>;
