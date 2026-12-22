import { parseDecimal, roundExact, type ExactDecimalValue } from '@loomtiq/decimal';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import type { UnitMeasurement } from '@loomtiq/quality';

/** A length or width the unit cannot be scored with: not a length unit, or not above zero. */
class UnitSizeError extends Error {
  readonly code = 'unit_size_refused';

  constructor(
    readonly characteristicCode: string,
    readonly value: string,
    readonly unit: string,
  ) {
    super(
      `Characteristic "${characteristicCode}" must be a length above zero in a length unit; received ${value} ${unit}.`,
    );
  }
}

export interface PointsPerAreaInput {
  readonly totalPoints: ExactDecimalValue;
  readonly length: UnitMeasurement;
  readonly width: UnitMeasurement;
  /** The area the figure is given per, such as 100 square yards: `per` squares of `lengthUnit`. */
  readonly areaBasis: { readonly per: string; readonly lengthUnit: string };
  readonly resultDecimals: number;
}

/** The exact factor of a length unit in metres, from the unit table. */
function metresPerUnit(unitCode: string): ExactDecimalValue | null {
  if (!isKnownUnit(unitCode)) {
    return null;
  }
  const info = unitInfo(unitCode);
  if (info.dimension !== 'length' || info.factor === null) {
    return null;
  }
  return parseDecimal(info.factor);
}

function lengthInMetres(measurement: UnitMeasurement): ExactDecimalValue {
  const refusal = new UnitSizeError(
    measurement.characteristicCode,
    measurement.value,
    measurement.unit,
  );
  const factor = metresPerUnit(measurement.unit);
  if (factor === null) {
    throw refusal;
  }
  const value = parseDecimal(measurement.value);
  if (!value.gt(0)) {
    throw refusal;
  }
  return value.times(factor);
}

/**
 * Points per area = total points × per × f² ÷ (length in metres × width in metres), where f is the
 * exact metre factor of the basis's length unit. One division at the end and one half-up rounding,
 * so a figure exactly on a band edge stays on it (ADR-0026 amendment, Q5).
 */
export function pointsPerArea(input: PointsPerAreaInput): string {
  const basisFactor = metresPerUnit(input.areaBasis.lengthUnit);
  if (basisFactor === null) {
    throw new RangeError(
      `The area basis unit "${input.areaBasis.lengthUnit}" is not a length unit of the unit table.`,
    );
  }
  const numerator = input.totalPoints
    .times(parseDecimal(input.areaBasis.per))
    .times(basisFactor)
    .times(basisFactor);
  const areaInSquareMetres = lengthInMetres(input.length).times(lengthInMetres(input.width));
  return roundExact(numerator.dividedBy(areaInSquareMetres), input.resultDecimals, 'half-up');
}
