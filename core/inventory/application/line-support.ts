import { z } from 'zod';
import {
  allocationErrors,
  documentNumberErrors,
  handlingUnitErrors,
  inventoryCommandErrors,
  itemRoundModes,
  materialRequestErrors,
  placeRuleErrors,
  stockCountErrors,
  trackingErrors,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { unitDecimals } from '@loomtiq/quantity';
import {
  hasTooManyDecimals,
  takesWholeRest,
  toBaseQuantity,
  type BaseQuantity,
  type TenantUnitDecimals,
} from '../domain/base-quantity';
import { readBalances, type BalanceRead } from '../infra/balance-repository';
import type { ItemCopyRecord } from '../infra/item-copy-repository';
import type { InventoryPorts } from './ports';

type InventoryCommandError =
  | (typeof inventoryCommandErrors)[keyof typeof inventoryCommandErrors]
  | (typeof materialRequestErrors)[keyof typeof materialRequestErrors]
  | (typeof allocationErrors)[keyof typeof allocationErrors]
  | (typeof stockCountErrors)[keyof typeof stockCountErrors]
  | (typeof trackingErrors)[keyof typeof trackingErrors]
  | (typeof handlingUnitErrors)[keyof typeof handlingUnitErrors]
  | (typeof placeRuleErrors)[keyof typeof placeRuleErrors]
  | (typeof documentNumberErrors)[keyof typeof documentNumberErrors];

/** Union of every `inventoryCommandErrors[*].code` and `materialRequestErrors[*].code` and `allocationErrors[*].code` and `stockCountErrors[*].code` and `trackingErrors[*].code` and `handlingUnitErrors[*].code`. */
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

/** A typed quantity, and the key it takes stock from (absent when it adds new stock). */
export interface TypedQuantity {
  readonly field: string;
  readonly quantity: { value: string; unit: string };
  readonly takenFromKeyId?: string;
  /** What the hold the line draws on holds, in the key's base unit. */
  readonly holdBase?: string;
  /** A count of the whole key, not a quantity taken from it. */
  readonly isCounted?: boolean;
}

/** The typed quantities of lines that add new stock, field `lines.<n>`. */
export function newQuantities(
  lines: readonly { quantity: { value: string; unit: string } }[],
): TypedQuantity[] {
  return lines.map((line, index) => ({ field: `lines.${index}`, quantity: line.quantity }));
}

/** The typed quantities of lines that take stock from their stock key, field `lines.<n>`. */
export function quantitiesTakenFrom(
  lines: readonly { stockKeyId: string; quantity: { value: string; unit: string } }[],
): TypedQuantity[] {
  return lines.map((line, index) => ({
    field: `lines.${index}`,
    quantity: line.quantity,
    takenFromKeyId: line.stockKeyId,
  }));
}

/** One read of the tenant's decimals for every unit code the lines name; none without the port. */
async function tenantDecimalsOf(
  tx: AppDatabase,
  ports: Pick<InventoryPorts, 'unitDecimals'>,
  lines: readonly TypedQuantity[],
): Promise<TenantUnitDecimals> {
  if (ports.unitDecimals === undefined || lines.length === 0) {
    return new Map();
  }
  return ports.unitDecimals(tx, [...new Set(lines.map((line) => line.quantity.unit))]);
}

/**
 * Refuses the first typed quantity with more decimals than its unit allows, at its quantity field.
 * It never rounds (ADR-0012). The tenant's unit table gives the decimals where the host wired it,
 * else the standard table. A quantity that takes the whole rest of an existing balance (or its
 * hold) is let through so stock that already holds a fraction is never stranded. The balances are
 * read only when a quantity is too precise, once for all of them.
 */
export async function refuseTooManyDecimals(
  tx: AppDatabase,
  units: { ports: Pick<InventoryPorts, 'unitDecimals'>; unitCodes: ReadonlyMap<string, string> },
  lines: readonly TypedQuantity[],
): Promise<void> {
  const { unitCodes } = units;
  const tenantDecimals = await tenantDecimalsOf(tx, units.ports, lines);
  const tooPrecise = lines.filter((line) => hasTooManyDecimals(line.quantity, tenantDecimals));
  if (tooPrecise.length === 0) {
    return;
  }
  const keyIds = tooPrecise.flatMap((line) => line.takenFromKeyId ?? []);
  const balances = new Map((await readBalances(tx, keyIds)).map((read) => [read.stockKeyId, read]));
  for (const line of tooPrecise) {
    if (takesRestOfKey(line, balances, unitCodes)) {
      continue;
    }
    const { value, unit } = line.quantity;
    const allowed = tenantDecimals.get(unit) ?? unitDecimals(unit);
    refuseWith(
      inventoryCommandErrors.quantityTooPrecise,
      `${line.field}.quantity`,
      `${value} ${unit}, at most ${allowed} decimals`,
    );
  }
}

function takesRestOfKey(
  line: TypedQuantity,
  balances: ReadonlyMap<string, BalanceRead>,
  unitCodes: ReadonlyMap<string, string>,
): boolean {
  const held = line.takenFromKeyId === undefined ? undefined : balances.get(line.takenFromKeyId);
  const unit = held === undefined ? undefined : unitCodes.get(held.baseUnitId);
  if (held === undefined || unit === undefined) {
    return false;
  }
  return takesWholeRest(line.quantity, {
    unit,
    onHand: held.onHand,
    reserved: held.reserved,
    holdBase: line.holdBase,
    isCounted: line.isCounted,
  });
}
