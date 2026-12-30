import { en } from '@loomtiq/i18n';

const SYMBOL_PREFIX = 'unit.symbol.';
const TRAILING_ZEROS = /\.?0+$/;

/** The standard units' short labels by code ("MTR" is "m"), read once from the catalogue. */
const unitSymbols = new Map(
  Object.entries(en)
    .filter(([key]) => key.startsWith(SYMBOL_PREFIX))
    .map(([key, symbol]) => [key.slice(SYMBOL_PREFIX.length), symbol]),
);

/** The decimal string without the zeros after the point, still as text: "90.800000" reads "90.8", "2.000000" reads "2". */
function shortDecimal(value: string): string {
  return value.includes('.') ? value.replace(TRAILING_ZEROS, '') : value;
}

/** A unit as a person reads it: "m". One the catalogue does not list shows its code. */
export const unitText = (unit: string): string => unitSymbols.get(unit) ?? unit;

/** An amount with its unit: "1000 mPa·s". A reading without a unit (C62) shows the amount alone. */
export function amountWithUnit(amount: string, unit: string): string {
  const symbol = unitText(unit);
  return symbol === '' ? amount : `${amount} ${symbol}`;
}

/** A quantity as a person reads it: "90.8 m". The value stays a string. */
export function quantityText({ value, unit }: { value: string; unit: string }): string {
  return amountWithUnit(shortDecimal(value), unit);
}
