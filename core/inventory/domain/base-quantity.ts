import { parseDecimal, plainString, type RoundMode } from '@loomtiq/decimal';
import { convertByFactor, convertQuantity, unitInfo, type Quantity } from '@loomtiq/quantity';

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
