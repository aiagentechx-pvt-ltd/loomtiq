import type { packageWeightResults, Quantity } from '@loomtiq/contracts';
import { packageWeightLimits } from '@loomtiq/contracts';
import { ExactDecimal, parseDecimal, roundExact } from '@loomtiq/decimal';

type PackageWeightResult = (typeof packageWeightResults)[number];

export interface WeightTolerance {
  readonly overPercent: string;
  readonly underPercent: string;
}

export interface PackageWeightInput {
  /** Null when the package declares no gross weight. */
  readonly declared: Quantity | null;
  readonly measured: Quantity;
  /** Null when the edition gives no tolerance. */
  readonly tolerance: WeightTolerance | null;
}

export interface PackageWeightCheck {
  readonly result: PackageWeightResult;
  /** Measured less declared, in the declared unit. Null when not checked. */
  readonly difference: string | null;
  /** The difference as a percent of the declared weight, for showing only. Null when not checked. */
  readonly differencePercent: string | null;
}

const wholeAsPercent = new ExactDecimal(100);

const notChecked: PackageWeightCheck = {
  result: 'not_checked',
  difference: null,
  differencePercent: null,
};

function weightResultOf(againstUpper: number, againstLower: number): PackageWeightResult {
  if (againstUpper > 0) {
    return 'over';
  }
  return againstLower < 0 ? 'under' : 'within';
}

/**
 * Compares the measured gross weight with the declared one as exact decimals, scaled by 100
 * so no division decides the result. The percent shown is rounded; the result never uses it.
 * A zero declared weight declares nothing to check against.
 */
export function checkPackageWeight({
  declared,
  measured,
  tolerance,
}: PackageWeightInput): PackageWeightCheck {
  if (declared === null || tolerance === null) {
    return notChecked;
  }
  if (declared.unit !== measured.unit) {
    throw new Error(
      `Weights must share a unit: declared in "${declared.unit}", measured in "${measured.unit}".`,
    );
  }
  const declaredWeight = parseDecimal(declared.value);
  if (declaredWeight.isZero()) {
    return notChecked;
  }
  const measuredWeight = parseDecimal(measured.value);
  const scaledMeasured = measuredWeight.times(wholeAsPercent);
  const upperLimit = declaredWeight.times(wholeAsPercent.plus(tolerance.overPercent));
  const lowerLimit = declaredWeight.times(wholeAsPercent.minus(tolerance.underPercent));
  const difference = measuredWeight.minus(declaredWeight);
  return {
    result: weightResultOf(scaledMeasured.cmp(upperLimit), scaledMeasured.cmp(lowerLimit)),
    difference: difference.toFixed(),
    differencePercent: roundExact(
      difference.times(wholeAsPercent).div(declaredWeight),
      packageWeightLimits.percentDecimals,
      'half-up',
    ),
  };
}
