import { z } from 'zod';
import type { Quantity } from '@loomtiq/contracts';
import { parseDecimal, plainString, roundExact } from '@loomtiq/decimal';

/** The most a vehicle's weighed gross may differ from the invoice gross, as a percent of the invoice. */
export interface GateWeightTolerance {
  /** A decimal string such as "1". */
  readonly percent: string;
}

/** A gate weight tolerance is a percent from zero up to this. */
const WEIGHT_TOLERANCE_MAX_PERCENT = 100;

const gateWeightToleranceSchema = z.object({
  percent: z
    .string()
    .regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/)
    .pipe(z.string().refine((percent) => parseDecimal(percent).lte(WEIGHT_TOLERANCE_MAX_PERCENT))),
});

/** The tolerance the host passed when it is valid; an invalid one gives no verdict, never a crash. */
export function validWeightTolerance(tolerance: unknown): GateWeightTolerance | undefined {
  const parsed = gateWeightToleranceSchema.safeParse(tolerance);
  return parsed.success ? parsed.data : undefined;
}

type WeightVariance =
  | { kind: 'differentUnits' }
  | {
      kind: 'compared';
      unit: string;
      /** Weighed less invoiced, signed ("+60", "-60.5", "0"). */
      difference: string;
      /** The difference as a percent of the invoice gross, signed, one decimal. Null when the invoice gross is zero. */
      percent: string | null;
      /** Null when no tolerance is given or there is no percent to judge. */
      verdict: 'within' | 'beyond' | null;
    };

const PERCENT_DECIMALS = 1;
const WHOLE_AS_PERCENT = parseDecimal('100');

function signed(text: string): string {
  return text.startsWith('-') || parseDecimal(text).isZero() ? text : `+${text}`;
}

/**
 * Weighed gross less invoice gross, as exact decimals. Weights in two units are never subtracted.
 * The verdict compares scaled values, so no rounded percent decides it.
 */
export function weightVariance(
  weighed: Quantity,
  invoiced: Quantity,
  tolerance?: GateWeightTolerance,
): WeightVariance {
  if (weighed.unit !== invoiced.unit) {
    return { kind: 'differentUnits' };
  }
  const invoicedWeight = parseDecimal(invoiced.value);
  const difference = parseDecimal(weighed.value).minus(invoicedWeight);
  const scaledDifference = difference.abs().times(WHOLE_AS_PERCENT);
  const hasPercent = !invoicedWeight.isZero();
  const limit = tolerance ? invoicedWeight.times(parseDecimal(tolerance.percent)) : null;
  let verdict: 'within' | 'beyond' | null = null;
  if (hasPercent && limit !== null) {
    verdict = scaledDifference.lte(limit) ? 'within' : 'beyond';
  }
  return {
    kind: 'compared',
    unit: weighed.unit,
    difference: signed(plainString(difference)),
    percent: hasPercent
      ? signed(
          roundExact(
            difference.times(WHOLE_AS_PERCENT).div(invoicedWeight),
            PERCENT_DECIMALS,
            'half-up',
          ),
        )
      : null,
    verdict,
  };
}
