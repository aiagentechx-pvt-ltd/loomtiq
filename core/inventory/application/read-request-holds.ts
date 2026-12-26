import type { AppDatabase } from '@loomtiq/db';
import {
  findReleasableReservationsOfRequest,
  type ReleasableReservation,
} from '../infra/reservation-repository';
import { heldOf, isOpen } from './release-reservations';

/** Stock that is still kept for one line of a material request. */
export interface OpenHold {
  readonly reservationId: string;
  readonly requestLineId: string;
  readonly stockKeyId: string;
  /** What it still holds, an exact decimal in the base unit of the item. */
  readonly heldBase: string;
  readonly baseUnitId: string;
}

/** Reservation ids are time-ordered. */
const oldestFirst = (left: ReleasableReservation, right: ReleasableReservation) =>
  left.id < right.id ? -1 : 1;

/**
 * The holds of a request of the branch that still hold something, oldest first. For the module that
 * owns the document the request serves, in its own transaction, so it sees what that transaction
 * held or issued. One query, and it takes no lock: take the request with `holdMaterialRequest`
 * first when nothing may change meanwhile. An unknown request, or one of another branch, has none.
 */
export async function readOpenHoldsOfRequest(
  tx: AppDatabase,
  {
    materialRequestId,
    branchId,
  }: { readonly materialRequestId: string; readonly branchId: string },
): Promise<readonly OpenHold[]> {
  const holds = await findReleasableReservationsOfRequest(tx, materialRequestId);
  return holds
    .filter((hold) => hold.branchId === branchId && isOpen(hold))
    .sort(oldestFirst)
    .map((hold) => ({
      reservationId: hold.id,
      requestLineId: hold.materialRequestLineId,
      stockKeyId: hold.stockKeyId,
      heldBase: heldOf(hold),
      baseUnitId: hold.baseUnitId,
    }));
}
