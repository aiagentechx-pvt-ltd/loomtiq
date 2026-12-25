import {
  itemImportErrors,
  itemMasterMessages,
  type CreateItemInput,
  type ItemData,
  type ItemImportPreview,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

/** The first row holds the headers. */
const FIRST_ITEM_ROW = 2;

/** As on the server, a code that exists is refused, ignoring case. */
export function memoryImportPreview(
  fileItems: readonly CreateItemInput[],
  items: readonly ItemData[],
): ItemImportPreview {
  const takenCodes = new Set(items.map(({ code }) => code.toLowerCase()));
  const rows = fileItems.map(({ code, name }, index) => {
    const isTaken = takenCodes.has(code.toLowerCase());
    return {
      rowNumber: index + FIRST_ITEM_ROW,
      code,
      name,
      outcome: isTaken ? ('refused' as const) : ('ready' as const),
      refusals: isTaken
        ? [
            {
              code: 'duplicate',
              field: 'code',
              message: itemMasterMessages.itemCodeTaken,
              value: code,
            },
          ]
        : [],
    };
  });
  const refusedCount = rows.filter(({ outcome }) => outcome === 'refused').length;
  return { rows, readyCount: rows.length - refusedCount, refusedCount };
}

export function rowsRefused({ rows }: ItemImportPreview): WriteFailureBody {
  return {
    ...itemImportErrors.rowsRefused,
    fields: rows.flatMap(({ rowNumber, refusals }) =>
      refusals.map(({ field, message }) => ({
        field: `rows.${rowNumber}`,
        message: `${field ?? 'row'}: ${message}`,
      })),
    ),
  };
}
