import { shelfLifeErrors } from '@loomtiq/contracts';
import { formatPlainDate } from '@loomtiq/ui/form';
import type { translate } from '@loomtiq/ui/shell';
import type { InventoryCommandFailure } from './http-inventory-command-api';

/**
 * The refusal carries the lot and its date only as text: `refuseExpiredStock` writes them and
 * `InventoryRefusal` puts them in brackets at the end, such as `… (L-9, 2026-12-24)`.
 */
const LOT_AND_DATE = /\((?<lot>.+), (?<date>\d{4}-\d{2}-\d{2})\)$/;

/**
 * Says which lot expired and when; null for any other refusal, or when the detail names no lot. For
 * loose stock only: a whole unit's refusal puts the unit's code before the lot.
 */
export function expiredLotWords(
  error: InventoryCommandFailure,
  t: typeof translate,
): string | null {
  if (error.code !== shelfLifeErrors.stockExpired.code) {
    return null;
  }
  const named = error.fieldMessage?.match(LOT_AND_DATE)?.groups;
  return named?.['lot'] && named['date']
    ? t('inventory.refusal.stockExpired', {
        lot: named['lot'],
        date: formatPlainDate(named['date']),
      })
    : null;
}
