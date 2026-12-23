import type { WorklistRow } from '@loomtiq/contracts';

/** One text key for a receipt, so worklist rows of the same receipt can be grouped. */
export function receiptKey(receipt: NonNullable<WorklistRow['receipt']>): string {
  return `${receipt.module}:${receipt.type}:${receipt.id}`;
}

/** Whether two rows belong to the same goods receipt or ASN. */
export function sharesReceipt(left: WorklistRow, right: WorklistRow): boolean {
  if (left.receipt === undefined || right.receipt === undefined) {
    return false;
  }
  return receiptKey(left.receipt) === receiptKey(right.receipt);
}
