import { orderImportFields, orderImportTemplateHeaders } from '@loomtiq/contracts';
import { writeXlsx } from '@loomtiq/migration';

/** Excel's type for an .xlsx workbook. */
export const purchaseOrderImportTemplateContentType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface PurchaseOrderImportTemplateFile {
  readonly name: string;
  readonly contentType: string;
  readonly body: Uint8Array;
}

const headers = orderImportFields.map((field) => orderImportTemplateHeaders[field]);

/**
 * Codes, numbers, dates and quantities stay text when typed into the empty template.
 * Line note is free text already; the format still keeps pasted values as strings.
 */
const textColumns = orderImportFields.map((_, index) => index);

/** The downloadable blank .xlsx clerks fill for a purchase-order import. */
export async function buildPurchaseOrderImportTemplateFile(): Promise<PurchaseOrderImportTemplateFile> {
  return {
    name: 'purchase-order-import.xlsx',
    contentType: purchaseOrderImportTemplateContentType,
    body: await writeXlsx([
      {
        name: 'Orders',
        headers,
        rows: [],
        textColumns,
      },
    ]),
  };
}

/** The import template; no query or branch is required. */
export function readPurchaseOrderImportTemplate(): Promise<PurchaseOrderImportTemplateFile> {
  return buildPurchaseOrderImportTemplateFile();
}
