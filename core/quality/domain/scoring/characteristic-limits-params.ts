import { inventoryReadLimits } from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { isKnownUnit } from '@loomtiq/quantity';
import { z } from 'zod';
import { packCodeSchema } from '../pack/defects-pack';

const decimalMessage = `Write a decimal as a string such as "50" or "-1.5", with up to ${inventoryReadLimits.integerDigits} digits before the decimal point and ${inventoryReadLimits.decimalDigits} decimals.`;

const signedDecimalPattern = new RegExp(
  `^-?(0|[1-9][0-9]{0,${inventoryReadLimits.integerDigits - 1}})(\\.[0-9]{1,${inventoryReadLimits.decimalDigits}})?$`,
);

/** `abort` stops the later checks, which would throw on text that is not a decimal. */
const signedDecimalSchema = z
  .string(decimalMessage)
  .regex(signedDecimalPattern, { message: decimalMessage, abort: true });

const toleranceSchema = signedDecimalSchema.refine(
  (tolerance) => compareDecimal(tolerance, '0') >= 0,
  { message: 'A tolerance is zero or more.' },
);

/** Strict, so a misspelt limit is refused instead of leaving that side open. */
const limitSetSchema = z
  .strictObject({
    unit: z.string().refine(isKnownUnit, {
      message: 'Enter a unit code from the unit table, such as KGM.',
    }),
    min: signedDecimalSchema.exactOptional(),
    max: signedDecimalSchema.exactOptional(),
    /** How far outside `min` or `max` a figure may be and still be within tolerance. */
    tolerance: toleranceSchema.default('0'),
  })
  .superRefine(({ min, max }, ctx) => {
    if (min === undefined && max === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Give a minimum, a maximum or both.' });
    }
    if (min !== undefined && max !== undefined && compareDecimal(min, max) > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['min'],
        message: `The minimum ${min} is above the maximum ${max}.`,
      });
    }
  });

/** The parameters of the `characteristic_limits` scoring method: a limit set for each characteristic it judges. */
export const characteristicLimitsParamsSchema = z.object({
  resultDecimals: z.number().int().min(0).max(inventoryReadLimits.decimalDigits),
  characteristics: z
    .record(packCodeSchema, limitSetSchema)
    .refine((characteristics) => Object.keys(characteristics).length > 0, {
      message: 'List at least one characteristic with its limits.',
    }),
});

export type CharacteristicLimitsParams = z.infer<typeof characteristicLimitsParamsSchema>;
export type LimitSet = z.infer<typeof limitSetSchema>;
