import type { ExpectedReceiptRecord } from './ports';

/** The expected receipt with the number a screen shows. Only a submitted one reaches a visit or a slot. */
export function receiptRefOf(
  receipts: ReadonlyMap<string, ExpectedReceiptRecord>,
  expectedReceiptId: string,
): { id: string; number: string } {
  const receipt = receipts.get(expectedReceiptId);
  if (!receipt?.number) {
    throw new Error(`Expected receipt ${expectedReceiptId} has no number to show.`);
  }
  return { id: receipt.id, number: receipt.number };
}
