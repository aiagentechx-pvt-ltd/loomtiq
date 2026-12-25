import { shelfLifeErrors } from '@loomtiq/contracts';
import { formatPlainDate } from '@loomtiq/ui/form';
import type { useMessages, MessageKey } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

const lifeWords: Readonly<Record<string, MessageKey>> = {
  [shelfLifeErrors.stockExpired.code]: 'inventory.refusal.stockExpired',
  [shelfLifeErrors.dispatchLifeTooShort.code]: 'shipping.refusal.dispatchLifeTooShort',
};

/**
 * The refusal carries the lot and its date only as text: `assertLifeLeft` writes them at the end,
 * such as `… (ITEM-1, lot L-9, 2026-12-24)`.
 */
const LOT_AND_DATE = /, lot (?<lot>.+), (?<date>\d{4}-\d{2}-\d{2})\)$/;

/** Which lot may not leave, and its date; null for any other refusal, or when it names no lot. */
export function lifeRefusalWords(
  failure: WriteFailureBody,
  t: ReturnType<typeof useMessages>,
): string | null {
  const key = lifeWords[failure.code];
  const { lot, date } = failure.fields?.[0]?.message.match(LOT_AND_DATE)?.groups ?? {};
  if (key === undefined || lot === undefined || date === undefined) {
    return null;
  }
  return t(key, { lot, date: formatPlainDate(date) });
}
