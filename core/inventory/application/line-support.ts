import { z } from 'zod';
import { inventoryCommandErrors, itemRoundModes } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { toBaseQuantity, type BaseQuantity } from '../domain/base-quantity';
import type { ItemCopyRecord } from '../infra/item-copy-repository';
import type { InventoryPorts } from './ports';

/** A business refusal: `WRITE-001` with the field, the rule and the value that broke it. */
export function refuse(field: string, message: string, value: string): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message: `${message} (${value})` }],
  });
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
        `${field}.quantity`,
        quantity.unit,
      );
    }
    throw error;
  }
}
