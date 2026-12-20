import type { ExpectedReceiptDetail, Quantity } from '@loomtiq/contracts';
import { addDecimal } from '@loomtiq/decimal';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

const SUBTITLE_SEPARATOR = ' · ';
const TOTAL_SEPARATOR = ', ';

/** The distinct purchase order numbers of the lines, in line order. */
function purchaseOrderNumbers(expected: ExpectedReceiptDetail): string[] {
  const numbers = expected.lines
    .map((line) => line.purchaseOrder.number)
    .filter((number): number is string => number !== null && number !== '');
  return [...new Set(numbers)];
}

export function purchaseOrderLabel(expected: ExpectedReceiptDetail): string {
  return textOrDash(purchaseOrderNumbers(expected).join(TOTAL_SEPARATOR));
}

/** What the lines expect, one exact total per unit; units are never added together. */
export function expectedTotals(expected: ExpectedReceiptDetail): Quantity[] {
  const totals = new Map<string, string>();
  for (const line of expected.lines) {
    const { unit, value } = line.quantity;
    totals.set(unit, addDecimal(totals.get(unit) ?? '0', value));
  }
  return [...totals].map(([unit, value]) => ({ value, unit }));
}

/** The purchase order numbers and the expected totals; a part with nothing to show is left out. */
export function receivingSubtitle(
  expected: ExpectedReceiptDetail,
  expectedText: (quantities: string) => string,
): string {
  const totals = expectedTotals(expected).map((total) => quantityText(total));
  const parts = [
    purchaseOrderNumbers(expected).join(TOTAL_SEPARATOR),
    totals.length === 0 ? '' : expectedText(totals.join(TOTAL_SEPARATOR)),
  ];
  return parts.filter((part) => part !== '').join(SUBTITLE_SEPARATOR);
}

export interface SavedStamp {
  key: Extract<
    MessageKey,
    | 'purchasing.receiving.stamp.saved'
    | 'purchasing.receiving.stamp.started'
    | 'purchasing.receiving.stamp.none'
  >;
  /** The instant the words name; null when there is none. */
  at: string | null;
}

/** A save this session wins; otherwise the draft's own start; otherwise nothing is saved. */
export function savedStampOf(savedAt: string | null, startedAt: string | null): SavedStamp {
  if (savedAt !== null) return { key: 'purchasing.receiving.stamp.saved', at: savedAt };
  if (startedAt !== null) return { key: 'purchasing.receiving.stamp.started', at: startedAt };
  return { key: 'purchasing.receiving.stamp.none', at: null };
}
