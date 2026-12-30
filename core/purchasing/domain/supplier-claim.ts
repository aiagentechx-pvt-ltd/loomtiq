import type { SupplierClaimEntryKind, SupplierClaimStatus } from '@loomtiq/contracts';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';

/** What is still open of a claim, and the state that follows from it. */
export interface ClaimBalance {
  readonly open: string;
  readonly status: SupplierClaimStatus;
}

/**
 * The claim after `quantity` of what was open is settled or withdrawn. The caller has checked that
 * no more is taken than was open.
 */
export function claimAfter(
  open: string,
  taken: { kind: SupplierClaimEntryKind; quantity: string },
): ClaimBalance {
  const left = subtractDecimal(open, taken.quantity);
  if (compareDecimal(left, '0') > 0) {
    return { open: left, status: 'partly_settled' };
  }
  return { open: left, status: taken.kind === 'withdrawn' ? 'withdrawn' : 'settled' };
}
