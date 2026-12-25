import {
  dispatchErrors,
  documentNumberErrors,
  entryDecimalsErrors,
  shelfLifeErrors,
} from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';
import type { AppDatabase } from '@loomtiq/db';
import { lockDispatch } from '../infra/dispatch-repository';

export const DISPATCH_FIELD = 'dispatchId';

/** One of the contract's refusals, such as `dispatchErrors.dispatchNotFound`. */
export type DispatchError =
  | (typeof dispatchErrors)[keyof typeof dispatchErrors]
  | (typeof documentNumberErrors)[keyof typeof documentNumberErrors]
  | (typeof entryDecimalsErrors)[keyof typeof entryDecimalsErrors]
  | (typeof shelfLifeErrors)['stockExpired' | 'dispatchLifeTooShort'];

/** The status each refusal travels with. The body carries the dispatch code, not this one. */
const STATUS_CODE: Record<DispatchError['code'], WriteErrorCode> = {
  stock_line_not_found: WriteErrorCode.notFound,
  stock_not_dispatchable: WriteErrorCode.invalid,
  quantity_not_in_base_unit: WriteErrorCode.invalid,
  stock_in_handling_unit: WriteErrorCode.invalid,
  unit_not_found: WriteErrorCode.notFound,
  unit_not_dispatchable: WriteErrorCode.invalid,
  unit_inside_named_unit: WriteErrorCode.invalid,
  quantity_too_precise: WriteErrorCode.invalid,
  unit_not_mapped: WriteErrorCode.invalid,
  dispatch_too_many_keys: WriteErrorCode.invalid,
  stock_on_other_dispatches: WriteErrorCode.conflict,
  dispatch_not_found: WriteErrorCode.notFound,
  dispatch_already_shipped: WriteErrorCode.conflict,
  dispatch_cancelled: WriteErrorCode.conflict,
  dispatch_unit_changed: WriteErrorCode.conflict,
  dispatch_stock_gone: WriteErrorCode.conflict,
  dispatch_place_counting: WriteErrorCode.conflict,
  number_taken: WriteErrorCode.invalid,
  stock_expired: WriteErrorCode.invalid,
  dispatch_life_too_short: WriteErrorCode.invalid,
};

/**
 * A coded shipping refusal. It is a `WriteError`, so every host filter gives it its status, and
 * its body carries the contract code and message instead of the generic ones.
 */
export class ShippingRefusal extends WriteError {
  constructor(
    private readonly refusal: DispatchError,
    field: string,
    value: string,
  ) {
    const code = STATUS_CODE[refusal.code];
    super(code, writeErrorMessage(code), {
      fields: [{ field, message: `${refusal.message} (${value})` }],
    });
    this.name = 'ShippingRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusal.code, message: this.refusal.message };
  }
}

/** Refuses with a contract error, naming the field and the value that broke it (R16). */
export function refuseWith(error: DispatchError, field: string, value: string): never {
  throw new ShippingRefusal(error, field, value);
}

/**
 * Locks the dispatch and refuses unless it is there and still ready. The lock comes before every
 * other read, so two commands on one dispatch cannot both pass. The status is judged here, before
 * any version check, so the clerk of a dispatch that has moved on is told why.
 */
export async function lockReadyDispatch(
  tx: AppDatabase,
  target: { dispatchId: string; branchId: string },
) {
  const locked = await lockDispatch(tx, target);
  if (!locked) {
    return refuseWith(dispatchErrors.dispatchNotFound, DISPATCH_FIELD, target.dispatchId);
  }
  if (locked.status === 'shipped') {
    refuseWith(dispatchErrors.dispatchAlreadyShipped, DISPATCH_FIELD, locked.number);
  }
  if (locked.status === 'cancelled') {
    refuseWith(dispatchErrors.dispatchCancelled, DISPATCH_FIELD, locked.number);
  }
  return locked;
}
