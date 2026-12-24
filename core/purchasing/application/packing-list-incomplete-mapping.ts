import {
  packingListErrors,
  packingListPreviewSchema,
  type PackingListMapping,
  type PackingListPreview,
} from '@loomtiq/contracts';
import type { RawTable } from '@loomtiq/migration';
import type { PackingListDeclaredPackage } from './packing-list-package-rows';
import { documentFromPreamble } from './packing-list-parse';

/** A preview whose required column is missing: the suggestion, and every row refused. */
function incompleteMappingPreview(parsed: {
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
  return packingListPreviewSchema.parse({
    supplierDocumentNumber: documentFromPreamble(parsed.table.preamble),
    commandId: null,
    liveReceipt: null,
    headers: parsed.table.headers,
    mapping: parsed.mapping,
    suggestedMapping: parsed.suggestedMapping,
    rows,
    readyCount: 0,
    refusedCount: rows.length,
    lines: [],
  });
}

/** The commit-time answer for an incomplete mapping: only the preview, because no row was read. */
export function incompleteMappingResult(parsed: Parameters<typeof incompleteMappingPreview>[0]) {
  return {
    preview: incompleteMappingPreview(parsed),
    replaces: null,
    documentDate: null,
    readyPackages: new Map<number, PackingListDeclaredPackage>(),
  };
}
