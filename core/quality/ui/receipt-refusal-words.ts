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
]);

type CatalogueTranslate = (key: MessageKey, values?: { value: string }) => string;

/** The request number or receipt id the server put at the end of the field message. */
function refusalValue(failure: DecisionFailure): string {
  const message = failure.fields?.[0]?.message;
  if (message === undefined || message.trim() === '') {
    return '';
  }
  const tokens = message.trim().split(/\s+/);
  return tokens[tokens.length - 1] ?? '';
}

/** Catalogue words when this refusal code is one of the receipt-related ones; otherwise null. */
export function cataloguedReceiptRefusalWords(
  failure: DecisionFailure,
  t: CatalogueTranslate,
): string | null {
  // Decide also refuses request_not_ready, but names no request number on the receipt field.
  if (failure.code === 'request_not_ready' && failure.fields?.[0]?.field !== 'receipt') {
    return null;
  }
  const key = refusalCatalogueKeys.get(failure.code);
  return key === undefined ? null : t(key, { value: refusalValue(failure) });
}

/** Words for a receipt command refusal, from the catalogue when the code is known. */
export function receiptRefusalWords(failure: DecisionFailure, t: CatalogueTranslate): string {
  return cataloguedReceiptRefusalWords(failure, t) ?? refusalSentence(failure);
}
