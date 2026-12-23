import type { MessageKey } from '@loomtiq/ui/shell';
import type { DecisionFailure } from './quality-read-api';

const refusalCatalogueKeys = {
  receipt_result_failed: 'quality.receipt.resultFailed',
  receipt_result_exists: 'quality.receipt.resultExists',
  receipt_already_released: 'quality.receipt.alreadyReleased',
  receipt_nothing_to_reject: 'quality.receipt.nothingToReject',
  request_not_ready: 'quality.receipt.requestNotReady',
  receipt_not_found: 'quality.receipt.notFound',
} as const satisfies Record<string, MessageKey>;

/** Catalogue words when this refusal code is one of the receipt-related ones; otherwise null. */
export function cataloguedReceiptRefusalWords(
  failure: DecisionFailure,
  t: (key: MessageKey) => string,
): string | null {
  const key = refusalCatalogueKeys[failure.code as keyof typeof refusalCatalogueKeys];
  return key === undefined ? null : t(key);
}

/** Words for a receipt command refusal, from the catalogue when the code is known. */
export function receiptRefusalWords(
  failure: DecisionFailure,
  t: (key: MessageKey) => string,
): string {
  return cataloguedReceiptRefusalWords(failure, t) ?? failure.message;
}
