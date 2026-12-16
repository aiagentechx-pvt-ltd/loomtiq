import { supplierPortalErrors, type submitterKinds } from '@loomtiq/contracts';
import { refuseWith } from './errors';

/** A supplier user's documents are recorded as the supplier's; our staff's as the buyer's. */
export function submitterOf(partyId: string | null | undefined): (typeof submitterKinds)[number] {
  return partyId ? 'supplier' : 'buyer';
}

/** A supplier user acts only for its own supplier; the database refuses too, this names the id. */
export function assertOwnSupplier(partyId: string | null | undefined, supplierId: string): void {
  if (partyId && partyId !== supplierId) {
    refuseWith(supplierPortalErrors.supplierNotYours, 'supplierId', supplierId);
  }
}

/** The application checks again, naming the receipt, though the database already hides another supplier's. */
export function assertOwnReceipt(
  partyId: string | null | undefined,
  receipt: { readonly id: string; readonly supplierId: string },
): void {
  if (partyId && partyId !== receipt.supplierId) {
    refuseWith(supplierPortalErrors.supplierNotYours, 'expectedReceiptId', receipt.id);
  }
}
