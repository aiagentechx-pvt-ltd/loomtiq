import {
  inspectionVerdicts,
  inventoryCommandLimits,
  inventoryReadLimits,
} from '@loomtiq/contracts';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import { z } from 'zod';

const decimalMessage = `Write a decimal as a string such as "40" or "1.5", with up to ${inventoryReadLimits.decimalDigits} decimals.`;

const decimalPattern = new RegExp(
  `^(0|[1-9][0-9]{0,${inventoryReadLimits.integerDigits - 1}})(\\.[0-9]{1,${inventoryReadLimits.decimalDigits}})?$`,
);

/**
 * A decimal string with no leading zeros. A JSON number is refused: it would be read as a float.
 * The checks after it read the text as a number, so they do not run on any other text.
 */
const decimalSchema = z
  .string(decimalMessage)
  .regex(decimalPattern, { message: decimalMessage, abort: true });

const codeSchema = z
  .string()
  .regex(new RegExp(`^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`));

/** The decimal as a whole number of millionths, so two decimals compare without a JavaScript number. */
function toMillionths(decimal: string): bigint {
  const [whole = '', fraction = ''] = decimal.split('.');
  return BigInt(whole + fraction.padEnd(inventoryReadLimits.decimalDigits, '0'));
}

const positiveDecimalSchema = decimalSchema.refine((decimal) => toMillionths(decimal) > 0n, {
  message: 'Enter a decimal above zero.',
});

/** A length unit of the unit table, such as YRD, so the area factor is the table's exact factor. */
const lengthUnitSchema = z
  .string()
  .refine((code) => isKnownUnit(code) && unitInfo(code).dimension === 'length', {
    message: 'Enter a length unit code from the unit table, such as YRD or MTR.',
  });

const unitBandSchema = z.object({
  grade: codeSchema,
  upTo: positiveDecimalSchema,
  verdict: z.enum(inspectionVerdicts),
});

/** The pack's parameters of the `four_point` scoring method. */
export const fourPointParamsSchema = z
  .object({
    classPoints: z.record(codeSchema, z.number().int().positive()),
    unitBands: z.array(unitBandSchema).min(1, 'Unit bands must list at least one band.'),
    lotAverageLimit: positiveDecimalSchema,
    areaBasis: z.object({ per: positiveDecimalSchema, lengthUnit: lengthUnitSchema }),
    lengthCharacteristic: codeSchema,
    widthCharacteristic: codeSchema,
    resultDecimals: z.number().int().min(0).max(3),
  })
  .superRefine((params, ctx) => {
    params.unitBands.forEach((band, index) => {
      const previousBand = params.unitBands[index - 1];
      if (previousBand === undefined) {
        return;
      }
      if (toMillionths(band.upTo) <= toMillionths(previousBand.upTo)) {
        ctx.addIssue({
          code: 'custom',
          path: ['unitBands', index, 'upTo'],
          message: `Band "${band.grade}" ends at ${band.upTo}, which is not above ${previousBand.upTo}.`,
        });
      }
    });
    const lastBand = params.unitBands.at(-1);
    if (
      lastBand?.verdict === 'fail' &&
      toMillionths(params.lotAverageLimit) >= toMillionths(lastBand.upTo)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['lotAverageLimit'],
        message: `The lot average limit ${params.lotAverageLimit} is not below ${lastBand.upTo}, where the last failing band ends.`,
      });
    }
  });

export type FourPointParams = z.infer<typeof fourPointParamsSchema>;
