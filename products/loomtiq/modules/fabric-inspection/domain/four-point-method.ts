import { compareDecimal, parseDecimal, roundExact, type ExactDecimalValue } from '@loomtiq/decimal';
import {
  MissingCharacteristicsError,
  type ScoreLotInput,
  type ScoreResult,
  type ScoreUnitInput,
  type ScoringMethod,
  type UnitDefect,
  type UnitMeasurement,
} from '@loomtiq/quality';
import { fourPointLimits } from './four-point-limits';
import { fourPointParamsSchema, type FourPointParams } from './four-point-params';
import { pointsPerArea } from './points-per-area';

const fourPointKey = 'four_point';

const fourPointMeasures = {
  pointsTotal: 'points_total',
  pointsPerArea: 'points_per_area',
  averagePointsPerArea: 'average_points_per_area',
} as const;

/** A defect whose severity class has no points in the standard's parameters. */
class UnknownSeverityClassError extends Error {
  readonly code = 'unknown_severity_class';

  constructor(readonly severityClassCode: string) {
    super(`Severity class "${severityClassCode}" has no points in the ${fourPointKey} parameters.`);
  }
}

function totalPointsOf(
  defects: readonly UnitDefect[],
  classPoints: FourPointParams['classPoints'],
): ExactDecimalValue {
  return defects.reduce((total, defect) => {
    const points = Object.hasOwn(classPoints, defect.severityClassCode)
      ? classPoints[defect.severityClassCode]
      : undefined;
    if (points === undefined) {
      throw new UnknownSeverityClassError(defect.severityClassCode);
    }
    return total.plus(parseDecimal(String(points)));
  }, parseDecimal('0'));
}

function sizeMeasurements(
  measurements: readonly UnitMeasurement[],
  params: FourPointParams,
): { length: UnitMeasurement; width: UnitMeasurement } {
  const length = measurements.find(
    (measurement) => measurement.characteristicCode === params.lengthCharacteristic,
  );
  const width = measurements.find(
    (measurement) => measurement.characteristicCode === params.widthCharacteristic,
  );
  if (length === undefined || width === undefined) {
    const missingCodes = [
      ...(length === undefined ? [params.lengthCharacteristic] : []),
      ...(width === undefined ? [params.widthCharacteristic] : []),
    ];
    throw new MissingCharacteristicsError(fourPointKey, missingCodes);
  }
  return { length, width };
}

/** The first band whose edge is at or above the rounded figure; beyond the last band fails. */
function unitJudgement(
  figure: string,
  unitBands: FourPointParams['unitBands'],
): Pick<ScoreResult, 'grade' | 'verdict'> {
  const band = unitBands.find((unitBand) => compareDecimal(unitBand.upTo, figure) >= 0);
  if (band === undefined) {
    return { grade: null, verdict: 'fail' };
  }
  return { grade: band.grade, verdict: band.verdict };
}

/** A unit fails above the last band that does not fail; there is no limit when every band fails. */
function failingAbove(unitBands: FourPointParams['unitBands']): { limit?: string } {
  const lastBand = unitBands.filter((unitBand) => unitBand.verdict !== 'fail').at(-1);
  return lastBand === undefined ? {} : { limit: lastBand.upTo };
}

function scoreUnit(input: ScoreUnitInput): ScoreResult {
  const params = fourPointParamsSchema.parse(input.parameters);
  const totalPoints = totalPointsOf(input.defects, params.classPoints);
  const figure = pointsPerArea({
    totalPoints,
    ...sizeMeasurements(input.measurements, params),
    areaBasis: params.areaBasis,
    resultDecimals: params.resultDecimals,
  });
  return {
    measures: [
      { code: fourPointMeasures.pointsTotal, value: roundExact(totalPoints, 0, 'half-up') },
      {
        code: fourPointMeasures.pointsPerArea,
        value: figure,
        ...failingAbove(params.unitBands),
      },
    ],
    ...unitJudgement(figure, params.unitBands),
  };
}

function unitFigureOf(unitScore: ScoreResult): string {
  const measure = unitScore.measures.find(
    (unitMeasure) => unitMeasure.code === fourPointMeasures.pointsPerArea,
  );
  if (measure === undefined) {
    throw new RangeError(
      `A finished unit's score has no "${fourPointMeasures.pointsPerArea}" measure to average.`,
    );
  }
  return measure.value;
}

/** The plain mean of the units' stored, rounded figures, rounded once (ADR-0026 amendment, Q6). */
function scoreLot(input: ScoreLotInput): ScoreResult {
  const params = fourPointParamsSchema.parse(input.parameters);
  if (input.unitScores.length === 0) {
    throw new RangeError(`The ${fourPointKey} lot figure needs at least one finished unit.`);
  }
  const sum = input.unitScores.reduce(
    (total, unitScore) => total.plus(parseDecimal(unitFigureOf(unitScore))),
    parseDecimal('0'),
  );
  const unitCount = parseDecimal(String(input.unitScores.length));
  const average = roundExact(sum.dividedBy(unitCount), params.resultDecimals, 'half-up');
  const measures = [
    {
      code: fourPointMeasures.averagePointsPerArea,
      value: average,
      limit: params.lotAverageLimit,
    },
  ];
  if (compareDecimal(average, params.lotAverageLimit) > 0) {
    return { measures, grade: null, verdict: 'fail' };
  }
  const anyUnitFlagged = input.unitScores.some((unitScore) => unitScore.verdict !== 'pass');
  return { measures, grade: null, verdict: anyUnitFlagged ? 'within_tolerance' : 'pass' };
}

/** The 4-point method: points per area of each unit, and the mean figure of a lot. */
export const fourPointMethod: ScoringMethod = {
  key: fourPointKey,
  version: 1,
  parametersSchema: fourPointParamsSchema,
  scoreUnit,
  scoreLot,
  settableLimits: fourPointLimits,
};
