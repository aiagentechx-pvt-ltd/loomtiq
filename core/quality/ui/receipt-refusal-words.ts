import type { MessageKey } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import type { DecisionFailure } from './quality-read-api';

const refusalCatalogueKeys: ReadonlyMap<string, MessageKey> = new Map([
  ['receipt_result_failed', 'quality.receipt.resultFailed'],
  ['receipt_result_exists', 'quality.receipt.resultExists'],
  ['receipt_already_released', 'quality.receipt.alreadyReleased'],
  ['receipt_nothing_to_reject', 'quality.receipt.nothingToReject'],
  ['request_not_ready', 'quality.receipt.requestNotReady'],
  ['receipt_not_found', 'quality.receipt.notFound'],
  ['held_stock_not_covered', 'quality.disposition.heldStockNotCovered'],
  ['stock_key_under_inspection', 'quality.disposition.stockKeyUnderInspection'],
  ['held_stock_short', 'quality.disposition.heldStockShort'],
]);

type CatalogueTranslate = (key: MessageKey, values?: { value: string }) => string;

/** What the server put after the refusal's own message in the field message: a request number, a receipt id or the stock that differs. */
function refusalValue(failure: DecisionFailure): string {
  const message = failure.fields?.[0]?.message;
  if (message === undefined || !message.startsWith(failure.message)) {
    return '';
  }
  return message.slice(failure.message.length).trim();
}

/** Catalogue words when this refusal code is one of the listed ones and names its value; otherwise null. */
export function cataloguedReceiptRefusalWords(
  failure: DecisionFailure,
  t: CatalogueTranslate,
): string | null {
  // Decide also refuses request_not_ready, but names no request number on the receipt field.
  if (failure.code === 'request_not_ready' && failure.fields?.[0]?.field !== 'receipt') {
    return null;
  }
  const key = refusalCatalogueKeys.get(failure.code);
  const value = refusalValue(failure);
  return key === undefined || value === '' ? null : t(key, { value });
}

/** Words for a refused receipt command or move, from the catalogue when the code is known. */
export function receiptRefusalWords(failure: DecisionFailure, t: CatalogueTranslate): string {
  return cataloguedReceiptRefusalWords(failure, t) ?? refusalSentence(failure);
}
