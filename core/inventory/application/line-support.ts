import { z } from 'zod';
import {
  allocationErrors,
  inventoryCommandErrors,
  itemRoundModes,
  materialRequestErrors,
  stockCountErrors,
  trackingErrors,
} from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { toBaseQuantity, type BaseQuantity } from '../domain/base-quantity';
import type { ItemCopyRecord } from '../infra/item-copy-repository';

type InventoryCommandError =
  | (typeof inventoryCommandErrors)[keyof typeof inventoryCommandErrors]
  | (typeof materialRequestErrors)[keyof typeof materialRequestErrors]
  | (typeof allocationErrors)[keyof typeof allocationErrors]
  | (typeof stockCountErrors)[keyof typeof stockCountErrors]
  | (typeof trackingErrors)[keyof typeof trackingErrors];

/** Union of every `inventoryCommandErrors[*].code` and `materialRequestErrors[*].code` and `allocationErrors[*].code` and `stockCountErrors[*].code` and `trackingErrors[*].code`. */
export type InventoryRefusalCode = InventoryCommandError['code'];

/**
 * A coded inventory refusal: still `WRITE-001` with the same field text, plus the
 * contract code so the HTTP filter maps by code, never by English.
 */
export class InventoryRefusal extends WriteError {
  readonly refusalCode: InventoryRefusalCode;

  constructor(refusalCode: InventoryRefusalCode, field: string, message: string, value: string) {
    super(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field, message: `${message} (${value})` }],
    });
    this.name = 'InventoryRefusal';
    this.refusalCode = refusalCode;
  }
}

/** A business refusal: `WRITE-001` with the field, the rule and the value that broke it. */
export function refuse(field: string, message: string, value: string): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message: `${message} (${value})` }],
  });
}

/** A coded refusal from `inventoryCommandErrors`; carries `refusalCode` for the filter. */
export function refuseWith(error: InventoryCommandError, field: string, value: string): never {
  throw new InventoryRefusal(error.code, field, error.message, value);
}

/** Refused at the field that was sent, until posting stores the lot or handling unit. */
export function refuseLotOrHandlingUnit(
  field: string,
  line: { readonly lot?: unknown; readonly handlingUnit?: unknown },
): void {
  if (line.lot !== undefined) {
    refuseWith(inventoryCommandErrors.notSupportedYet, `${field}.lot`, 'lot');
  }
  if (line.handlingUnit !== undefined) {
    refuseWith(inventoryCommandErrors.notSupportedYet, `${field}.handlingUnit`, 'handlingUnit');
  }
}

/** The entered quantity in the item's base unit. A unit with no conversion is refused. */
export function baseQuantityOf(
  unitCodes: ReadonlyMap<string, string>,
  entered: {
    quantity: { value: string; unit: string };
    item: ItemCopyRecord;
    field: string;
  },
): BaseQuantity {
  const { quantity, item, field } = entered;
  const baseUnit = unitCodes.get(item.baseUnitId);
  if (baseUnit === undefined) {
    throw new Error(`Item ${item.id} has base unit ${item.baseUnitId}, which has no unit code.`);
  }
  try {
    return toBaseQuantity(quantity, {
      baseUnit,
      conversions: [],
      roundMode: z.enum(itemRoundModes).parse(item.roundMode),
    });
  } catch (error) {
    if (error instanceof RangeError) {
      return refuseWith(
        inventoryCommandErrors.unitNotConvertible,
        `${field}.quantity`,
        quantity.unit,
      );
    }
    throw error;
  }
}
