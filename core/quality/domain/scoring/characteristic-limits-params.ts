import { inventoryReadLimits, quantitySchema } from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import { isKnownUnit } from '@loomtiq/quantity';
import { z } from 'zod';
import { packCodeSchema } from '../pack/defects-pack';
import { addRepeatedCodeIssues } from '../pack/standards-pack';

const decimalMessage = `Write a decimal as a string such as "48" or "-1.5", with up to ${inventoryReadLimits.integerDigits} digits before the decimal point and ${inventoryReadLimits.decimalDigits} decimals.`;

const decimalPattern = new RegExp(
  `^-?(0|[1-9][0-9]{0,${inventoryReadLimits.integerDigits - 1}})(\\.[0-9]{1,${inventoryReadLimits.decimalDigits}})?$`,
);

/** The checks across fields read the text as a decimal, so any other text stops them from running. */
const decimalSchema = z
  .string(decimalMessage)
  .regex(decimalPattern, { message: decimalMessage, abort: true });

const toleranceSchema = decimalSchema.refine((tolerance) => compareDecimal(tolerance, '0') >= 0, {
  message: 'A tolerance is zero or more.',
});

const limitedCharacteristicSchema = z
  .object({
    code: packCodeSchema,
    /** The unit the limits are in. A reading in another unit is converted to it, or refused. */
    unit: quantitySchema.shape.unit.refine(isKnownUnit, {
      message: 'Enter a unit code from the unit table, such as KGM.',
    }),
    min: decimalSchema.nullable(),
    max: decimalSchema.nullable(),
    /** How far beyond a limit a figure may be and still be within tolerance. "0" allows nothing. */
    tolerance: toleranceSchema,
    /** The decimals a reading is rounded to before it is judged. */
    decimals: z.number().int().min(0).max(inventoryReadLimits.decimalDigits),
  })
  .superRefine(({ code, min, max, tolerance, decimals }, ctx) => {
    if (min === null && max === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['min'],
        message: `Characteristic "${code}" needs a lowest limit, a highest limit or both.`,
      });
    }
    if (min !== null && max !== null && compareDecimal(min, max) > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['min'],
        message: `The lowest limit ${min} of "${code}" is above its highest limit ${max}.`,
      });
    }
    Object.entries({ min, max, tolerance }).forEach(([field, decimal]) => {
      if (decimal !== null && parseDecimal(decimal).decimalPlaces() > decimals) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: `${decimal} of "${code}" has more than the ${decimals} decimals its readings are rounded to.`,
        });
      }
    });
  });

/** The parameters of the `characteristic_limits` scoring method: each characteristic it judges, once. */
export const characteristicLimitsParamsSchema = z.object({
  characteristics: z
    .array(limitedCharacteristicSchema)
    .min(1, 'List at least one characteristic with its limits.')
    .superRefine((characteristics, ctx) =>
      addRepeatedCodeIssues(
        characteristics.map(({ code }) => code),
        [],
        ctx,
      ),
    ),
});

export type LimitedCharacteristic = z.infer<typeof limitedCharacteristicSchema>;
