import { stockCountErrors } from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryCommandFailure } from './http-inventory-command-api';

type Messages = ReturnType<typeof useMessages>;

export function openCountRefusalWords(error: InventoryCommandFailure, t: Messages): string {
  if (error.code === stockCountErrors.scopeOverlap.code) {
    const number = error.fieldMessage ?? '';
    return t('inventory.stockCount.open.error.scopeOverlap', {
      message: error.message,
      number: number === '' ? '' : `(${number})`,
    });
  }
  if (error.code === stockCountErrors.scopeTooLarge.code) {
    return t('inventory.stockCount.open.error.scopeTooLarge', {
      message: error.message,
      detail: error.fieldMessage ?? '',
    });
  }
  return error.message;
}
