import {
  inventoryReadLimits,
  orderImportErrors,
  orderImportFields,
  orderImportLimits,
  orderImportRequiredFields,
  orderImportTemplateHeaders,
  purchaseOrderImportSchema,
} from '@loomtiq/contracts';
import {
  applyMapping,
  ImportMappingError,
  type MappedRow,
  type TargetField,
} from '@loomtiq/migration';
import { PurchasingRefusal } from './errors';
import {
  assertImportFileSize,
  assertImportRowCount,
  parseTable,
  refuseOversizedDecimals,
  requirePreviewBranch,
} from './packing-list-parse';
import { parseQuery, type PurchasingReadCaller } from './read-support';

const quantityPrecision = inventoryReadLimits.integerDigits;
const dateFields = new Set(['orderDate', 'expectedDate']);
const decimalFields = new Set(['quantity', 'unitPrice']);

function fieldType(name: (typeof orderImportFields)[number]): TargetField['type'] {
  if (dateFields.has(name)) return 'date';
  if (decimalFields.has(name)) return 'decimal';
  return 'text';
}

const targetFields: TargetField[] = orderImportFields.map((name) => ({
  name,
  type: fieldType(name),
  label: orderImportTemplateHeaders[name],
  required: (orderImportRequiredFields as readonly string[]).includes(name),
  ...(decimalFields.has(name) ? { precision: quantityPrecision } : {}),
}));

const refuse = (
  error: (typeof orderImportErrors)[keyof typeof orderImportErrors],
  field: string,
): never => {
  throw new PurchasingRefusal(error, [{ field }]);
};

/** Parse the upload and map columns to order-import fields. */
export async function parsePurchaseOrderImport(
  caller: PurchasingReadCaller,
  input: { readonly payload: unknown; readonly fileBytes: Uint8Array },
) {
  requirePreviewBranch(
    caller.activeBranchId,
    'Choose a branch before you preview a purchase order import.',
  );
  assertImportFileSize(input.fileBytes.byteLength, orderImportLimits.fileBytesMax, () =>
    refuse(orderImportErrors.fileTooLarge, 'file'),
  );
  const request = parseQuery(purchaseOrderImportSchema, input.payload);
  const table = await parseTable(input.fileBytes, request.fileFormat, {
    sheet: 'Orders',
    refuseUnreadable: () => refuse(orderImportErrors.fileUnreadable, 'file'),
  });
  assertImportRowCount(table.rows.length, orderImportLimits.rowsMax);
  const missing = orderImportRequiredFields.find(
    (field) => !table.headers.includes(orderImportTemplateHeaders[field]),
  );
  if (missing !== undefined) refuse(orderImportErrors.columnMissing, missing);
  let mapped: MappedRow[];
  try {
    mapped = applyMapping(
      table,
      {
        sourceSystem: 'order-import',
        entity: 'order-row',
        columns: orderImportFields
          .filter((field) => table.headers.includes(orderImportTemplateHeaders[field]))
          .map((field) => ({ source: orderImportTemplateHeaders[field], target: field })),
      },
      targetFields,
      { dateFormat: request.dateFormat, decimalSeparator: request.decimalSeparator },
    );
  } catch (error) {
    if (error instanceof ImportMappingError) refuse(orderImportErrors.columnMissing, 'mapping');
    throw error;
  }
  return {
    request,
    table,
    mapped: refuseOversizedDecimals(
      mapped,
      decimalFields,
      (field) => orderImportTemplateHeaders[field as keyof typeof orderImportTemplateHeaders],
    ),
  };
}
