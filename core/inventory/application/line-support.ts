import { z } from 'zod';
import {
  allocationErrors,
  documentNumberErrors,
  entryDecimalsErrors,
  handlingUnitErrors,
  inventoryCommandErrors,
  itemRoundModes,
  materialRequestErrors,
  placeRuleErrors,
  shelfLifeErrors,
  stockCountErrors,
  trackingErrors,
} from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage, type CommandSession } from '@loomtiq/write';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { unitDecimals } from '@loomtiq/quantity';
import {
  hasTooManyDecimals,
  takesWholeRest,
  toBaseQuantity,
  type BaseQuantity,
  type AllowedDecimals,
} from '../domain/base-quantity';
import { readBalances, type BalanceRead } from '../infra/balance-repository';
import type { ItemCopyRecord } from '../infra/item-copy-repository';
import type { EntryDecimals, InventoryPorts } from './ports';

type InventoryCommandError =
  | (typeof inventoryCommandErrors)[keyof typeof inventoryCommandErrors]
  | (typeof materialRequestErrors)[keyof typeof materialRequestErrors]
  | (typeof allocationErrors)[keyof typeof allocationErrors]
  | (typeof stockCountErrors)[keyof typeof stockCountErrors]
  | (typeof trackingErrors)[keyof typeof trackingErrors]
  | (typeof shelfLifeErrors)[keyof typeof shelfLifeErrors]
  | (typeof handlingUnitErrors)[keyof typeof handlingUnitErrors]
  | (typeof placeRuleErrors)[keyof typeof placeRuleErrors]
  | (typeof documentNumberErrors)[keyof typeof documentNumberErrors]
  | (typeof entryDecimalsErrors)[keyof typeof entryDecimalsErrors];

/** The code of every refusal an inventory command can give. */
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
  /** The line's item, whose base unit is checked too. Absent when not found: the posting refuses it. */
  readonly item?: ItemCopyRecord | undefined;
  readonly takenFromKeyId?: string;
  /** What the hold the line draws on holds, in the key's base unit. */
  readonly holdBase?: string;
  /** A count of the whole key, not a quantity taken from it. */
  readonly isCounted?: boolean;
}

/** The items a command read before it checks its quantities. */
export interface ItemsRead {
  itemOf(itemId: string): ItemCopyRecord | undefined;
  itemOfKey(stockKeyId: string): ItemCopyRecord | undefined;
}

/** The typed quantities of lines that add new stock, field `lines.<n>`. */
export function newQuantities(
  lines: readonly { itemId: string; quantity: { value: string; unit: string } }[],
  items: ItemsRead,
): TypedQuantity[] {
  return lines.map((line, index) => ({
    field: `lines.${index}`,
    quantity: line.quantity,
    item: items.itemOf(line.itemId),
  }));
}

/** The typed quantities of lines that take stock from their stock key, field `lines.<n>`. */
export function quantitiesTakenFrom(
  lines: readonly { stockKeyId: string; quantity: { value: string; unit: string } }[],
  items: ItemsRead,
): TypedQuantity[] {
  return lines.map((line, index) => ({
    field: `lines.${index}`,
    quantity: line.quantity,
    item: items.itemOfKey(line.stockKeyId),
    takenFromKeyId: line.stockKeyId,
  }));
}

/** What the check of typed quantities needs beside them. */
export interface EntryCheck {
  readonly ports: Pick<InventoryPorts, 'entryDecimals'>;
  readonly branchId: string;
  /** Unit code by unit id, for the base unit of every item read. */
  readonly unitCodes: ReadonlyMap<string, string>;
}

type EntryAnswers = ReadonlyMap<string, EntryDecimals>;

/** One read of the entry decimals for every entered unit and every base unit of the lines. */
async function entryAnswersOf(
  session: Pick<CommandSession<unknown>, 'tx' | 'scope'>,
  check: EntryCheck,
  lines: readonly TypedQuantity[],
): Promise<EntryAnswers> {
  const { ports, branchId, unitCodes } = check;
  const asked = new Set(
    lines.flatMap(({ quantity, item }) => {
      const baseUnit = item && unitCodes.get(item.baseUnitId);
      return baseUnit === undefined ? [quantity.unit] : [quantity.unit, baseUnit];
    }),
  );
  const answers = await ports.entryDecimals(session.tx, {
    scope: session.scope,
    branchId,
    unitCodes: [...asked],
  });
  for (const code of asked) {
    if (!answers.has(code)) {
      throw new Error(`The entry decimals of unit ${code} were asked for and not answered.`);
    }
  }
  return answers;
}

/**
 * The line's quantity in its item's base unit, when it is entered in another unit and the branch is
 * connected: both quantities are sent, so both must fit.
 */
function convertedForExternalSystem(
  line: TypedQuantity,
  answers: EntryAnswers,
  unitCodes: ReadonlyMap<string, string>,
): TypedQuantity[] {
  const { item, quantity, field } = line;
  const baseUnit = item && unitCodes.get(item.baseUnitId);
  if (item === undefined || baseUnit === undefined || baseUnit === quantity.unit) {
    return [];
  }
  const kind = answers.get(baseUnit)?.kind;
  if (kind !== 'external_system' && kind !== 'unit_not_mapped') {
    return [];
  }
  const { baseQuantity } = baseQuantityOf(unitCodes, { quantity, item, field });
  return [{ ...line, quantity: baseQuantity }];
}

/** The decimals of every unit whose answer names them; the standard table decides for the rest. */
function decimalsOf(answers: EntryAnswers): AllowedDecimals {
  return new Map(
    [...answers].flatMap(([code, answer]) =>
      'decimals' in answer ? [[code, answer.decimals] as const] : [],
    ),
  );
}

/**
 * Refuses the first typed quantity in a unit that is not mapped to the branch's external system, or
 * with more decimals than may be entered at the branch, at its quantity field. It never rounds
 * (ADR-0012). In a connected branch the quantity in the base unit is held to the same rule. A
 * quantity that takes the whole rest of an existing balance (or its hold) may have more decimals, so
 * stock that already holds a fraction is never stranded. The balances are read only when a quantity
 * is too precise: at most once for the entered quantities and once for the converted ones.
 */
export async function refuseTooManyDecimals(
  session: Pick<CommandSession<unknown>, 'tx' | 'scope'>,
  check: EntryCheck,
  lines: readonly TypedQuantity[],
): Promise<void> {
  if (lines.length === 0) {
    return;
  }
  const { unitCodes } = check;
  const answers = await entryAnswersOf(session, check, lines);
  await refuseUnfit(session.tx, { answers, unitCodes }, lines);
  // Converted only once every entered quantity fits: an unmapped or too precise one may not convert.
  const converted = lines.flatMap((line) => convertedForExternalSystem(line, answers, unitCodes));
  await refuseUnfit(session.tx, { answers, unitCodes }, converted);
}

/** Refuses the first quantity whose unit is not mapped, else the first with too many decimals. */
async function refuseUnfit(
  tx: AppDatabase,
  known: { readonly answers: EntryAnswers; readonly unitCodes: ReadonlyMap<string, string> },
  checked: readonly TypedQuantity[],
): Promise<void> {
  const { answers, unitCodes } = known;
  const notMapped = checked.find(
    (line) => answers.get(line.quantity.unit)?.kind === 'unit_not_mapped',
  );
  if (notMapped !== undefined) {
    refuseWith(
      entryDecimalsErrors.unitNotMapped,
      `${notMapped.field}.quantity`,
      notMapped.quantity.unit,
    );
  }
  const allowedDecimals = decimalsOf(answers);
  const tooPrecise = checked.filter((line) => hasTooManyDecimals(line.quantity, allowedDecimals));
  if (tooPrecise.length === 0) {
    return;
  }
  const keyIds = tooPrecise.flatMap((line) => line.takenFromKeyId ?? []);
  const balances = new Map((await readBalances(tx, keyIds)).map((read) => [read.stockKeyId, read]));
  const refused = tooPrecise.find((line) => !takesRestOfKey(line, balances, unitCodes));
  if (refused !== undefined) {
    const { value, unit } = refused.quantity;
    const allowed = allowedDecimals.get(unit) ?? unitDecimals(unit);
    refuseWith(
      inventoryCommandErrors.quantityTooPrecise,
      `${refused.field}.quantity`,
      `${plainString(parseDecimal(value))} ${unit}, at most ${allowed} decimals`,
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
