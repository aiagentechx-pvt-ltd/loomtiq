import { z } from 'zod';
import {
  allocationErrors,
  inventoryCommandErrors,
  itemRoundModes,
  materialRequestErrors,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { toBaseQuantity, type BaseQuantity } from '../domain/base-quantity';
import type { ItemCopyRecord } from '../infra/item-copy-repository';
import type { InventoryPorts } from './ports';

type InventoryCommandError =
  | (typeof inventoryCommandErrors)[keyof typeof inventoryCommandErrors]
  | (typeof materialRequestErrors)[keyof typeof materialRequestErrors]
  | (typeof allocationErrors)[keyof typeof allocationErrors];

/** Union of every `inventoryCommandErrors[*].code` and `materialRequestErrors[*].code` and `allocationErrors[*].code`. */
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

/** The entered quantity in the item's base unit. A unit with no conversion is refused. */
export async function baseQuantityOf(
  tx: AppDatabase,
  ports: InventoryPorts,
  entered: {
    quantity: { value: string; unit: string };
    item: ItemCopyRecord;
    field: string;
  },
): Promise<BaseQuantity> {
  const { quantity, item, field } = entered;
  const codes = await ports.unitCodes(tx, [item.baseUnitId]);
  const baseUnit = codes.get(item.baseUnitId);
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
