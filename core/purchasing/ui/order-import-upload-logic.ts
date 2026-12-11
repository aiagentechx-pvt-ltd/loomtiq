import {
  packingListDateFormats,
  packingListFileFormats,
  type PurchaseOrderImport,
  type PurchaseOrderImportPreview,
} from '@loomtiq/contracts';
import { fileFormatOf } from './packing-list-upload-logic';

export {
  fileFormatOf,
  packingListDateFormatOptions,
  packingListDecimalOptions,
} from './packing-list-upload-logic';

/** Empty draft until the clerk names the source system. */
export function emptyOrderImportDraft(): Omit<PurchaseOrderImport, 'fileFormat'> {
  return {
    sourceSystemKey: '',
    decimalSeparator: '.',
    dateFormat: packingListDateFormats[0],
  };
}

export function orderImportRequestOf(
  draft: Omit<PurchaseOrderImport, 'fileFormat'>,
  fileFormat: (typeof packingListFileFormats)[number],
): PurchaseOrderImport {
  return { ...draft, fileFormat };
}

export function canPreviewOrderImport(
  draft: Omit<PurchaseOrderImport, 'fileFormat'>,
  file: File | null,
): boolean {
  return draft.sourceSystemKey !== '' && file !== null && fileFormatOf(file.name) !== null;
}

/** Commit needs a preview with no refused rows. */
export function canCommitOrderImport(preview: PurchaseOrderImportPreview | null): boolean {
  return preview !== null && preview.refusedCount === 0;
}
