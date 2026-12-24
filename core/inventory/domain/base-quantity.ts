import {
  compareDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
  type RoundMode,
} from '@loomtiq/decimal';
import {
  convertByFactor,
  convertQuantity,
  isKnownUnit,
  unitDecimals,
  unitInfo,
  type Quantity,
} from '@loomtiq/quantity';

export interface ItemUnits {
  readonly baseUnit: string;
  /** The item's own factors: `factor` base units in one `unit`. */
  readonly conversions: readonly { readonly unit: string; readonly factor: string }[];
  readonly roundMode: RoundMode;
}

export interface BaseQuantity {
  readonly baseQuantity: Quantity;
  /** `same` unit, a `standard` relation in the unit table, or the `item`'s own conversion. */
  readonly tier: 'same' | 'standard' | 'item';
  /** Base units in one entered unit. */
  readonly factor: string;
}

/** The exact factor between two units of one dimension, or null when the unit table has no fixed relation. */
function standardFactor(unit: string, baseUnit: string): string | null {
  const from = unitInfo(unit);
  const to = unitInfo(baseUnit);
  if (from.dimension !== to.dimension || from.factor === null || to.factor === null) {
    return null;
  }
  return plainString(parseDecimal(from.factor).dividedBy(parseDecimal(to.factor)));
}

/** Inventory design §6.4, tiers 1 and 2: the entered quantity in the item's base unit, and how it was made. */
export function toBaseQuantity(entered: Quantity, itemUnits: ItemUnits): BaseQuantity {
  const { baseUnit, conversions, roundMode } = itemUnits;
  if (entered.unit === baseUnit) {
    return { baseQuantity: entered, tier: 'same', factor: '1' };
  }
  const fixedFactor = standardFactor(entered.unit, baseUnit);
  if (fixedFactor !== null) {
    return {
      baseQuantity: convertQuantity(entered, baseUnit, roundMode),
      tier: 'standard',
      factor: fixedFactor,
    };
  }
  const conversion = conversions.find((candidate) => candidate.unit === entered.unit);
  if (conversion === undefined) {
    throw new RangeError(
      `${entered.unit} has no conversion to the base unit ${baseUnit}. Add the item's conversion for ${entered.unit}.`,
    );
  }
  return {
    baseQuantity: convertByFactor(entered, baseUnit, conversion.factor, roundMode),
    tier: 'item',
    factor: conversion.factor,
  };
}

/** The most decimals a quantity may have where it is entered, by unit code. */
export type AllowedDecimals = ReadonlyMap<string, number>;

/**
 * Whether a typed quantity has more decimals than its unit allows (ADR-0012: the server refuses,
 * it never rounds). The given decimals decide for the units they name, the standard table for the
 * rest. Trailing zeros are not decimals: stored values read back as `800.000000`. A unit in neither
 * table is not judged here: it is the item's base unit or the conversion step refuses it.
 */
export function hasTooManyDecimals(
  entered: Quantity,
  allowedDecimals: AllowedDecimals = new Map(),
): boolean {
  const allowed =
    allowedDecimals.get(entered.unit) ??
    (isKnownUnit(entered.unit) ? unitDecimals(entered.unit) : undefined);
  return allowed !== undefined && parseDecimal(entered.value).decimalPlaces() > allowed;
}

/** What a stock key holds, in its item's base unit, and the hold a line may take (if any). */
export interface HeldStock {
  readonly unit: string;
  readonly onHand: string;
  readonly reserved: string;
  readonly holdBase?: string;
  /** The quantity is a count of the whole key, so only all on hand compares. */
  readonly isCounted?: boolean;
}

function restsOf(held: HeldStock): string[] {
  if (held.holdBase !== undefined) {
    return [held.holdBase];
  }
  return held.isCounted
    ? [held.onHand]
    : [held.onHand, subtractDecimal(held.onHand, held.reserved)];
}

/**
 * Whether the typed quantity takes exactly the rest of the key: what its hold holds when it draws
 * on one, else all on hand or all that is not reserved. A count compares with all on hand alone.
 * Old stock that holds a fraction is never stranded.
 */
export function takesWholeRest(entered: Quantity, held: HeldStock): boolean {
  if (entered.unit !== held.unit) {
    return false;
  }
  const asked = plainString(parseDecimal(entered.value).abs());
  return restsOf(held).some((rest) => compareDecimal(asked, rest) === 0);
}
