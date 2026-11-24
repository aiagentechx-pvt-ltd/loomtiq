import { type RoundMode, fixedDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { type Quantity, quantity, unitInfo } from '@loomtiq/quantity';
import { currencyInfo } from './currency';
import { type Money, moneyFromExact } from './money';

/** Unit prices are NUMERIC(20,6): a price per piece can need more decimals than the currency (technical plan D14). */
export const UNIT_PRICE_PRECISION = 20;
export const UNIT_PRICE_SCALE = 6;

/** A price per unit, such as LKR 112.50 per KGM. The unit travels with the price. */
export interface UnitPrice {
  /** Exact decimal string with 6 decimals. */
  amount: string;
  /** Upper-case ISO 4217 code. */
  currency: string;
  /** UN/ECE Recommendation 20 code of the unit the price is per. */
  unit: string;
}

/** Build a UnitPrice. The currency and the unit must be known; the amount has at most 6 decimals. */
export function unitPrice(amount: string, currency: string, unit: string): UnitPrice {
  currencyInfo(currency);
  unitInfo(unit);
  return {
    amount: fixedDecimal(amount, UNIT_PRICE_PRECISION, UNIT_PRICE_SCALE, 'Unit price'),
    currency,
    unit,
  };
}

function assertPricedInUnit(value: Quantity, price: UnitPrice): void {
  if (value.unit !== price.unit) {
    throw new RangeError(
      `The quantity is in ${value.unit} but the price is per ${price.unit}. Convert the quantity to ${price.unit} first.`,
    );
  }
}

/**
 * Exact line amount, quantity times unit price, never rounded. Use it with
 * `roundLines` when the rounding policy is per document. Throws when the price
 * is per a different unit, so a per-kilogram price is never applied to a piece count.
 */
export function exactLineAmount(value: Quantity, price: UnitPrice): string {
  assertPricedInUnit(value, price);
  const checkedPrice = unitPrice(price.amount, price.currency, price.unit);
  const checkedQuantity = quantity(value.value, value.unit);
  return plainString(parseDecimal(checkedQuantity.value).times(parseDecimal(checkedPrice.amount)));
}

/** Line amount rounded once to the currency's decimals with an explicit mode. */
export function extendLine(value: Quantity, price: UnitPrice, mode: RoundMode): Money {
  return moneyFromExact(parseDecimal(exactLineAmount(value, price)), price.currency, mode);
}
