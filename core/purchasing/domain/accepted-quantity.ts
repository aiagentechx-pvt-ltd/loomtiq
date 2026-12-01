import { unpostedDiscrepancyKinds } from '@loomtiq/contracts';
import { ExactDecimal, parseDecimal, plainString } from '@loomtiq/decimal';

export interface DiscrepancyLine {
  kind: string;
  quantity: string;
  disposition: string;
}

const removedDispositions: readonly string[] = ['return', 'claim'];

function isRemoved(discrepancy: DiscrepancyLine): boolean {
  return (
    unpostedDiscrepancyKinds.some((kind) => kind === discrepancy.kind) ||
    removedDispositions.includes(discrepancy.disposition)
  );
}

/** The counted quantity less the goods that are damaged, wrong, returned or claimed. Never below zero. */
export function acceptedQuantity(
  counted: string,
  discrepancies: readonly DiscrepancyLine[],
): string {
  const removed = discrepancies
    .filter(isRemoved)
    .reduce(
      (total, discrepancy) => total.plus(parseDecimal(discrepancy.quantity)),
      new ExactDecimal(0),
    );
  const remaining = parseDecimal(counted).minus(removed);
  return plainString(remaining.isNegative() ? new ExactDecimal(0) : remaining);
}
