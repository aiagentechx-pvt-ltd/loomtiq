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

const priceAmount = z
  .string()
  .regex(
    new RegExp(`^(0|[1-9][0-9]{0,${unitPriceIntegerDigits - 1}})(\\.[0-9]{1,${unitPriceScale}})?$`),
    `A price has up to ${unitPriceIntegerDigits} digits and ${unitPriceScale} decimals.`,
  );

/** A price per unit. The unit travels with the price. */
export const unitPriceSchema = z.object({
  amount: priceAmount,
  currency: currencyCode,
  unit: quantitySchema.shape.unit,
});
