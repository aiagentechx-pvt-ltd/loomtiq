import {
  packingListDateFormats,
  packingListFileFormats,
  packingListTemplateHeaders,
  type PackingListImport,
  type PackingListMapping,
  type PackingListPreview,
} from '@loomtiq/contracts';

const emptyMapping: PackingListMapping = { fields: {}, attributes: {} };

/** Empty arrival date until the clerk enters one (rule 4). */
export function emptyPackingListDraft(supplierId: string): Omit<PackingListImport, 'fileFormat'> {
  return {
    supplierId,
    expectedArrivalDate: '',
    vehicleRef: null,
    decimalSeparator: '.',
    dateFormat: packingListDateFormats[0],
    mapping: emptyMapping,
    replaces: null,
  };
}

export function fileFormatOf(fileName: string): (typeof packingListFileFormats)[number] | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.csv')) return 'csv';
  return null;
}

export function packingListRequestOf(
  draft: Omit<PackingListImport, 'fileFormat'>,
  fileFormat: (typeof packingListFileFormats)[number],
): PackingListImport {
  return {
    ...draft,
    fileFormat,
    vehicleRef: draft.vehicleRef === '' ? null : draft.vehicleRef,
  };
}

export function canPreview(
  draft: Omit<PackingListImport, 'fileFormat'>,
  file: File | null,
): boolean {
  return (
    draft.supplierId !== '' &&
    draft.expectedArrivalDate !== '' &&
    file !== null &&
    fileFormatOf(file.name) !== null
  );
}

export function canImport(preview: PackingListPreview | null): boolean {
  return preview !== null && preview.refusedCount === 0 && preview.commandId !== null;
}

/**
 * True when a file may be imported in place of a receipt that was just voided. Another document
 * number means the person changed the file, so it no longer corrects that receipt.
 */
export function canImportInPlace(
  preview: PackingListPreview | null,
  voidedDocumentNumber: string | null,
): preview is PackingListPreview {
  return (
    preview !== null &&
    canImport(preview) &&
    preview.liveReceipt === null &&
    preview.supplierDocumentNumber === voidedDocumentNumber
  );
}

export function needsMappingConfirm(preview: PackingListPreview | null): boolean {
  return preview !== null && preview.suggestedMapping !== null;
}

/** Field labels for the mapping step, in template order. */
export function mappingFieldLabels(
  mapping: PackingListMapping,
): readonly { field: string; header: string; label: string }[] {
  return (Object.keys(packingListTemplateHeaders) as (keyof typeof packingListTemplateHeaders)[])
    .filter((field) => mapping.fields[field] !== undefined)
    .map((field) => ({
      field,
      header: mapping.fields[field] ?? '',
      label: packingListTemplateHeaders[field],
    }));
}

export const packingListDateFormatOptions = packingListDateFormats.map((value) => ({
  value,
  label: value,
}));

export const packingListDecimalOptions = [
  { value: '.' as const, label: '.' },
  { value: ',' as const, label: ',' },
];
