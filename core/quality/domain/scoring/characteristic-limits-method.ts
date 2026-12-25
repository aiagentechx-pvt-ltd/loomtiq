import {
  addDecimal,
  compareDecimal,
  parseDecimal,
  roundExact,
  subtractDecimal,
} from '@loomtiq/decimal';
import {
  characteristicLimitsParamsSchema,
  type LimitedCharacteristic,
} from './characteristic-limits-params';
import { exactValueIn } from './exact-conversion';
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

const characteristicLimitsKey = 'characteristic_limits';

const unitsFailedCode = 'units_failed';

/** The lowest and highest figure allowed. A null side is open. */
interface FigureRange {
  readonly min: string | null;
  readonly max: string | null;
}

interface JudgedReading {
  readonly measure: ScoredMeasure;
  readonly verdict: InspectionVerdict;
}

/** A reading in a unit that cannot be converted to the unit of its limits. */
class ReadingUnitError extends Error {
  readonly code = 'reading_unit_refused';

  constructor(
    readonly reading: UnitMeasurement,
    readonly limitUnit: string,
  ) {
    super(
      `Characteristic "${reading.characteristicCode}" has its limits in ${limitUnit}; received ${reading.value} ${reading.unit}, which does not convert to it.`,
    );
  }
}

function toleratedRange({ min, max, tolerance }: LimitedCharacteristic): FigureRange {
  return {
    min: min === null ? null : subtractDecimal(min, tolerance),
    max: max === null ? null : addDecimal(max, tolerance),
  };
}

function isWithin(figure: string, { min, max }: FigureRange): boolean {
  const reachesMin = min === null || compareDecimal(figure, min) >= 0;
  const staysUnderMax = max === null || compareDecimal(figure, max) <= 0;
  return reachesMin && staysUnderMax;
}

/** The end of the range closest to the figure, which is the one it crosses if it is outside. */
function nearestEnd(figure: string, { min, max }: FigureRange): { limit?: string } {
  if (min === null || max === null) {
    const onlyEnd = min ?? max;
    return onlyEnd === null ? {} : { limit: onlyEnd };
  }
  const toMin = parseDecimal(figure).minus(min).abs();
  const toMax = parseDecimal(figure).minus(max).abs();
  return { limit: toMin.lessThan(toMax) ? min : max };
}

/** Rounds the reading once, half-up, and judges the rounded figure (ADR-0026 amendment, Q5). */
function judgeReading(
  reading: UnitMeasurement,
  characteristic: LimitedCharacteristic,
): JudgedReading {
  const { code, unit, decimals } = characteristic;
  const value = exactValueIn(unit, reading);
  if (value === null) {
    throw new ReadingUnitError(reading, unit);
  }
  const figure = roundExact(value, decimals, 'half-up');
  const tolerated = toleratedRange(characteristic);
  const measure = { code, value: figure, ...nearestEnd(figure, tolerated) };
  if (isWithin(figure, characteristic)) {
    return { measure, verdict: 'pass' };
  }
  return { measure, verdict: isWithin(figure, tolerated) ? 'within_tolerance' : 'fail' };
}

function worstOf(verdicts: readonly InspectionVerdict[]): InspectionVerdict {
  if (verdicts.includes('fail')) {
    return 'fail';
  }
  return verdicts.includes('within_tolerance') ? 'within_tolerance' : 'pass';
}

function readingsByCode(measurements: readonly UnitMeasurement[]): Map<string, UnitMeasurement> {
  return new Map(measurements.map((reading) => [reading.characteristicCode, reading]));
}

/** Every characteristic with limits needs a reading, so a limit is never skipped in silence. */
function scoreUnit({ parameters, measurements }: ScoreUnitInput): ScoreResult {
  const { characteristics } = characteristicLimitsParamsSchema.parse(parameters);
  const readings = readingsByCode(measurements);
  const missingCodes = characteristics
    .map((characteristic) => characteristic.code)
    .filter((code) => !readings.has(code));
  if (missingCodes.length > 0) {
    throw new MissingCharacteristicsError(characteristicLimitsKey, missingCodes);
  }
  // The guard above leaves no reading undefined; the check here only narrows the type.
  const judged = characteristics.flatMap((characteristic) => {
    const reading = readings.get(characteristic.code);
    return reading === undefined ? [] : [judgeReading(reading, characteristic)];
  });
  return {
    measures: judged.map(({ measure }) => measure),
    grade: null,
    verdict: worstOf(judged.map(({ verdict }) => verdict)),
  };
}

/** One failed unit fails the lot: the units not inspected may have the same fault. */
function scoreLot({ unitScores }: ScoreLotInput): ScoreResult {
  if (unitScores.length === 0) {
    throw new RangeError(
      `The ${characteristicLimitsKey} lot result needs at least one finished unit.`,
    );
  }
  const verdicts = unitScores.map((unitScore) => unitScore.verdict);
  const failedUnits = verdicts.filter((verdict) => verdict === 'fail').length;
  return {
    measures: [{ code: unitsFailedCode, value: String(failedUnits), limit: '0' }],
    grade: null,
    verdict: worstOf(verdicts),
  };
}

/** Judges each reading of a unit against the limits its standard sets, and a lot by its worst unit. */
export const characteristicLimitsMethod: ScoringMethod = {
  key: characteristicLimitsKey,
  version: 1,
  parametersSchema: characteristicLimitsParamsSchema,
  scoreUnit,
  scoreLot,
};
