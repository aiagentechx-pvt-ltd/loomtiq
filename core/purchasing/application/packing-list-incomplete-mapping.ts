import {
  packingListErrors,
  packingListPreviewSchema,
  type PackingListImport,
  type PackingListMapping,
  type PackingListPreview,
} from '@loomtiq/contracts';
import type { RawTable } from '@loomtiq/migration';
import type { PackingListDeclaredPackage } from './packing-list-package-rows';
import { documentDateFromPreamble, documentFromPreamble, statedDateOf } from './packing-list-parse';

/** A preview whose required column is missing: the suggestion, and every row refused. */
function incompleteMappingPreview(parsed: {
  request: Pick<PackingListImport, 'dateFormat' | 'decimalSeparator'>;
  table: RawTable;
  mapping: PackingListMapping;
  suggestedMapping: PackingListMapping;
  missingField: string;
}): PackingListPreview {
  const issue = {
    code: packingListErrors.mappingIncomplete.code,
    field: parsed.missingField,
    message: packingListErrors.mappingIncomplete.message,
    value: null,
  };
  const rows = parsed.table.rows.map((row) => ({
    rowNumber: row.rowNumber,
    packageNumber: null,
    purchaseOrderNumber: null,
    purchaseOrderLineNumber: null,
    itemCode: null,
    purchaseOrderLineId: null,
    quantity: null,
    unitDecimals: null,
    outcome: 'refused' as const,
    issues: [issue],
  }));
  const headerDate = documentDateFromPreamble(parsed.table.preamble, {
    dateFormat: parsed.request.dateFormat,
    decimalSeparator: parsed.request.decimalSeparator,
  });
  return packingListPreviewSchema.parse({
    supplierDocumentNumber: documentFromPreamble(parsed.table.preamble),
    supplierDocumentDate: statedDateOf(headerDate),
    commandId: null,
    liveReceipt: null,
    headers: parsed.table.headers,
    mapping: parsed.mapping,
    suggestedMapping: parsed.suggestedMapping,
    rows,
    missingValues: [],
    unusedHeadings: [],
    readyCount: 0,
    refusedCount: rows.length,
    lines: [],
  });
}

/** The commit-time answer for an incomplete mapping: the preview and no packages, because no row was read. */
export function incompleteMappingResult(parsed: Parameters<typeof incompleteMappingPreview>[0]) {
  const preview = incompleteMappingPreview(parsed);
  return {
    preview,
    replaces: null,
    documentDate: preview.supplierDocumentDate,
    readyPackages: new Map<number, PackingListDeclaredPackage>(),
  };
}
