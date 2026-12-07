import { z } from 'zod';
import { quantitySchema } from './inventory-read';

/**
 * The shapes of `@loomtiq/money`, which this package may not import. A spec in
 * `tests/` proves they agree with the platform.
 */
const unitPriceScale = 6;
const unitPriceIntegerDigits = 14;

/** Three capital letters, as an ISO 4217 code. */
export const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'A currency is three capital letters.');

function decimalAmount(integerDigits: number, scale: number, label: string) {
  return z
    .string()
    .regex(
      new RegExp(`^(0|[1-9][0-9]{0,${integerDigits - 1}})(\\.[0-9]{1,${scale}})?$`),
      `${label} has up to ${integerDigits} digits and ${scale} decimals.`,
    );
}

const priceAmount = decimalAmount(unitPriceIntegerDigits, unitPriceScale, 'A price');

/** A price per unit. The unit travels with the price. */
export const unitPriceSchema = z.object({
  amount: priceAmount,
  currency: currencyCode,
  unit: quantitySchema.shape.unit,
});

const moneyScale = 4;
const moneyIntegerDigits = 16;

const moneyAmount = decimalAmount(moneyIntegerDigits, moneyScale, 'An amount');

/**
 * An amount with its currency. This is the looser edge check: the server checks the
 * decimals for the currency with `money()` from `@loomtiq/money`.
 */
export const moneySchema = z.object({ amount: moneyAmount, currency: currencyCode });

export type Money = z.infer<typeof moneySchema>;
