import {
  addDecimal,
  compareDecimal,
  parseDecimal,
  subtractDecimal,
  type ExactDecimalValue,
} from '@loomtiq/decimal';
import { characteristicFigure } from './characteristic-figure';
import { characteristicLimitsParamsSchema, type LimitSet } from './characteristic-limits-params';
import {
  MissingCharacteristicsError,
  type InspectionVerdict,
  type ScoredMeasure,
  type ScoreLotInput,
  type ScoreResult,
  type ScoreUnitInput,
  type ScoringMethod,
  type UnitMeasurement,
} from './method';

export const characteristicLimitsKey = 'characteristic_limits';

/** The codes of the counts a lot's score has, besides the characteristics'. */
export const characteristicLimitsLotMeasures = {
  unitsFailed: 'units_failed',
  unitsWithinTolerance: 'units_within_tolerance',
} as const;

/** A measure with the limit its figure is outside. */
type MeasureOutside = ScoredMeasure & { readonly limit: string };

interface Judgement {
  readonly verdict: InspectionVerdict;
  /** The limit the figure is outside. Absent when it is inside both. */
  readonly limit?: string;
}

function judge(figure: string, { min, max, tolerance }: LimitSet): Judgement {
  if (min !== undefined && compareDecimal(figure, min) < 0) {
    const isTolerated = compareDecimal(figure, subtractDecimal(min, tolerance)) >= 0;
    return { verdict: isTolerated ? 'within_tolerance' : 'fail', limit: min };
  }
  if (max !== undefined && compareDecimal(figure, max) > 0) {
    const isTolerated = compareDecimal(figure, addDecimal(max, tolerance)) <= 0;
    return { verdict: isTolerated ? 'within_tolerance' : 'fail', limit: max };
  }
  return { verdict: 'pass' };
}

function worstOf(verdicts: readonly InspectionVerdict[]): InspectionVerdict {
  if (verdicts.includes('fail')) {
    return 'fail';
  }
  return verdicts.includes('within_tolerance') ? 'within_tolerance' : 'pass';
}

/** Every listed characteristic needs a measurement, so a limit is never skipped in silence. */
function scoreUnit(input: ScoreUnitInput): ScoreResult {
  const { characteristics, resultDecimals } = characteristicLimitsParamsSchema.parse(
    input.parameters,
  );
  const measurementsByCode = new Map(
    input.measurements.map((measurement) => [measurement.characteristicCode, measurement]),
  );
  const missingCodes: string[] = [];
  const measuredLimits: { limitSet: LimitSet; measurement: UnitMeasurement }[] = [];
  for (const [code, limitSet] of Object.entries(characteristics)) {
    const measurement = measurementsByCode.get(code);
    if (measurement === undefined) {
      missingCodes.push(code);
    } else {
      measuredLimits.push({ limitSet, measurement });
    }
  }
  if (missingCodes.length > 0) {
    throw new MissingCharacteristicsError(characteristicLimitsKey, missingCodes);
  }
  const judged = measuredLimits.map(({ limitSet, measurement }) => {
    const value = characteristicFigure(measurement, limitSet.unit, resultDecimals);
    const { verdict, ...limitOutside } = judge(value, limitSet);
    return { verdict, measure: { code: measurement.characteristicCode, value, ...limitOutside } };
  });
  return {
    measures: judged.map(({ measure }) => measure),
    grade: null,
    verdict: worstOf(judged.map(({ verdict }) => verdict)),
  };
}

function distanceOutside({ value, limit }: MeasureOutside): ExactDecimalValue {
  return parseDecimal(value).minus(parseDecimal(limit)).abs();
}

/** The measure further outside its limit. Of two equally far, the lower figure, so unit order never matters. */
function furtherOutside(first: MeasureOutside, second: MeasureOutside): MeasureOutside {
  const order = distanceOutside(first).comparedTo(distanceOutside(second));
  if (order === 0) {
    return compareDecimal(first.value, second.value) <= 0 ? first : second;
  }
  return order > 0 ? first : second;
}

function isOutside(measure: ScoredMeasure): measure is MeasureOutside {
  return measure.limit !== undefined;
}

/** The furthest figure of each characteristic that a unit has outside its limits. */
function furthestMeasurePerCharacteristic(
  unitScores: readonly ScoreResult[],
): readonly MeasureOutside[] {
  const furthestByCode = new Map<string, MeasureOutside>();
  for (const measure of unitScores.flatMap((unitScore) => unitScore.measures).filter(isOutside)) {
    const furthest = furthestByCode.get(measure.code);
    furthestByCode.set(measure.code, furthest ? furtherOutside(furthest, measure) : measure);
  }
  return [...furthestByCode.values()].sort((first, second) => (first.code < second.code ? -1 : 1));
}

function scoreLot({ unitScores }: ScoreLotInput): ScoreResult {
  if (unitScores.length === 0) {
    throw new RangeError(
      `The ${characteristicLimitsKey} lot result needs at least one finished unit.`,
    );
  }
  const verdicts = unitScores.map((unitScore) => unitScore.verdict);
  const countOf = (counted: InspectionVerdict) =>
    String(verdicts.filter((verdict) => verdict === counted).length);
  return {
    measures: [
      { code: characteristicLimitsLotMeasures.unitsFailed, value: countOf('fail') },
      {
        code: characteristicLimitsLotMeasures.unitsWithinTolerance,
        value: countOf('within_tolerance'),
      },
      ...furthestMeasurePerCharacteristic(unitScores),
    ],
    grade: null,
    verdict: worstOf(verdicts),
  };
}

/** Judges each listed characteristic of a unit against its limits, and a lot by its worst unit. */
export const characteristicLimitsMethod: ScoringMethod = {
  key: characteristicLimitsKey,
  version: 1,
  parametersSchema: characteristicLimitsParamsSchema,
  scoreUnit,
  scoreLot,
};
