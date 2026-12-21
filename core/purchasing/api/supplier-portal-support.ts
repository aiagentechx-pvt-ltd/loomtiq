import {
  supplierCommitPackingListSchema,
  supplierPackingListImportSchema,
  supplierPortalErrors,
} from '@loomtiq/contracts';
import { PurchasingRefusal } from '../application/errors';
import { parseQuery } from '../application/read-support';
import { signedIn, type PurchasingRequest } from './request';

/** Refuses a user with no supplier with `not_a_supplier_user`; for routes that do not use the id. */
export function assertSupplierUser(request: PurchasingRequest): void {
  portalSupplier(request);
}

/** The supplier of the signed-in user; a user with none is refused with `not_a_supplier_user`. */
export function portalSupplier(request: PurchasingRequest): string {
  const principal = signedIn(request);
  if (!principal.partyId) {
    throw new PurchasingRefusal(supplierPortalErrors.notASupplierUser, [
      { field: 'partyId', detail: `user ${principal.auth.userId} has no supplier` },
    ]);
  }
  return principal.partyId;
}

/** The preview payload with the supplier of the signed-in user; any supplier in the payload is dropped. */
export function supplierPreviewInput(payload: unknown, supplierId: string) {
  return { ...parseQuery(supplierPackingListImportSchema, payload), supplierId };
}

/** The commit payload with the supplier of the signed-in user; any supplier in the payload is dropped. */
export function supplierCommitInput(payload: unknown, supplierId: string) {
  return { ...parseQuery(supplierCommitPackingListSchema, payload), supplierId };
}
