import { z } from 'zod';
import { commandId } from './inventory-commands';
import { quantitySchema } from './inventory-read';
import {
  attributeInputSchema,
  attributeText,
  attributeValueSchema,
  createItemSchema,
  itemAttributeValueTypes,
  itemMasterLimits,
  itemMasterMessages,
  itemSchema,
} from './item-master';
import { orderImportLimits } from './purchasing-order-import';
import {
  packingListDateFormats,
  packingListFileFormats,
  packingListIssueSchema,
  packingListRowOutcomes,
} from './purchasing-import';
import { queryText } from './query-text';
import { createUnitOfMeasureSchema } from './reference';

export const itemListLimits = {
  pageSizeDefault: 50,
  pageSizeMax: 200,
  searchLength: 100,
} as const;

export const itemImportLimits = {
  fileBytesMax: orderImportLimits.fileBytesMax,
  rowsMax: orderImportLimits.rowsMax,
} as const;

export const itemListStatuses = ['active', 'inactive', 'all'] as const;

const itemClassCode = itemSchema.shape.itemClass.unwrap();
const attributeCode = attributeInputSchema.shape.code;

/** Sorted by code, ignoring case, then id. A code is unique ignoring case, so it marks the page's end. */
export const itemListQuerySchema = z.object({
  search: queryText('search').trim().min(1).max(itemListLimits.searchLength).optional(),
  status: z.enum(itemListStatuses).default('active'),
  itemClass: itemClassCode.optional(),
  /** True lists only the items that miss an attribute their class requires. */
  incomplete: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((value) => value === true || value === 'true')
    .optional(),
  /** The code of the last row of the page before. */
  afterCode: queryText('afterCode').min(1).max(itemMasterLimits.codeLength).optional(),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(itemListLimits.pageSizeMax)
    .default(itemListLimits.pageSizeDefault),
});

export const itemListRowSchema = itemSchema
  .pick({
    id: true,
    code: true,
    name: true,
    baseUnitId: true,
    itemClass: true,
    active: true,
    version: true,
  })
  .extend({
    attributes: z.array(attributeValueSchema),
    /** Codes the item's class requires and the item lacks (ADR-0036 D3). Empty when it is complete. */
    missingAttributes: z.array(attributeCode),
  });

export const itemListPageSchema = z.object({
  rows: z.array(itemListRowSchema),
  nextAfterCode: z.string().nullable(),
  /** Items per status that match the search and the class. The status and incomplete filters do not change them. */
  counts: z.object({ active: z.number().int().min(0), inactive: z.number().int().min(0) }),
});

const label = z.string().min(1);

/** The pack's classes and attributes with their English words, in the pack's order. */
export const itemDefinitionsSchema = z.object({
  classes: z.array(z.object({ code: itemClassCode, label, required: z.array(attributeCode) })),
  attributes: z.array(
    z
      .object({
        code: attributeCode,
        label,
        appliesTo: z.array(z.enum(['item', 'variant'])).min(1),
        valueType: z.enum(itemAttributeValueTypes),
        /** Only a decimal has a unit. */
        unit: quantitySchema.shape.unit.nullable(),
        /** Only an enumerated attribute has values to choose from. */
        allowedValues: z.array(z.object({ value: z.string().min(1), label })),
      })
      .refine(({ valueType, unit }) => (valueType === 'decimal') === (unit !== null), {
        path: ['unit'],
        message: itemMasterMessages.definitionUnit,
      })
      .refine(
        ({ valueType, allowedValues }) => (valueType === 'enumerated') === allowedValues.length > 0,
        { path: ['allowedValues'], message: itemMasterMessages.definitionAllowedValues },
      ),
  ),
});

/** The upload beside the file: how the file writes numbers and dates. The browser parses nothing. */
export const itemImportUploadSchema = z.object({
  fileFormat: z.enum(packingListFileFormats),
  decimalSeparator: z.enum(['.', ',']),
  dateFormat: z.enum(packingListDateFormats),
});
export const itemImportCommitUploadSchema = itemImportUploadSchema.extend({ commandId });

/** One row the preview accepted. The import only creates items. */
export const itemImportRowSchema = z.strictObject({
  code: createItemSchema.shape.code,
  name: createItemSchema.shape.name,
  baseUnitCode: createUnitOfMeasureSchema.shape.code,
  baseDecimals: createItemSchema.shape.baseDecimals,
  roundMode: createItemSchema.shape.roundMode,
  itemClass: itemClassCode.nullable().default(null),
  /** Attribute code to the text of its cell. An empty cell is left out. */
  attributes: z.record(attributeCode, attributeText).default({}),
});

/** What one import command saves: the rows are part of it, so a repeated id with other rows is refused. */
export const commitItemImportSchema = z.object({
  commandId,
  rows: z.array(itemImportRowSchema).min(1).max(itemImportLimits.rowsMax),
});

/** `field` is the file's column header, or null for the whole row. */
export const itemImportRefusalSchema = packingListIssueSchema;

export const itemImportPreviewSchema = z.object({
  rows: z.array(
    z.object({
      rowNumber: z.number().int().min(1),
      code: z.string().nullable(),
      name: z.string().nullable(),
      outcome: z.enum(packingListRowOutcomes),
      /** Every reason the row is refused. Empty when it is ready. */
      refusals: z.array(itemImportRefusalSchema),
    }),
  ),
  readyCount: z.number().int().min(0),
  refusedCount: z.number().int().min(0),
});

export const itemImportCommitResultSchema = z.object({
  commandId,
  items: z.array(z.object({ id: z.uuid(), code: z.string() })),
});

export const itemImportErrors = {
  fileTooLarge: {
    code: 'item_file_too_large',
    message: 'The file is larger than the import allows.',
  },
  fileUnreadable: {
    code: 'item_file_unreadable',
    message: 'The file could not be read as a spreadsheet.',
  },
  columnMissing: {
    code: 'column_missing',
    message: 'A required column is not in the file.',
  },
  columnUnknown: {
    code: 'column_unknown',
    message: 'The file has a column that the import does not know.',
  },
  rowsRefused: {
    code: 'item_rows_refused',
    message: 'Some rows are refused. Fix them and upload again.',
  },
} as const;

export type ItemListQuery = z.infer<typeof itemListQuerySchema>;
export type ItemListRow = z.infer<typeof itemListRowSchema>;
export type ItemListPage = z.infer<typeof itemListPageSchema>;
export type ItemDefinitions = z.infer<typeof itemDefinitionsSchema>;
export type ItemImportRow = z.infer<typeof itemImportRowSchema>;
export type ItemImportPreview = z.infer<typeof itemImportPreviewSchema>;
export type CommitItemImportInput = z.infer<typeof commitItemImportSchema>;
export type ItemImportCommitResult = z.infer<typeof itemImportCommitResultSchema>;
