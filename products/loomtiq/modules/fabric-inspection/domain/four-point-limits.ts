import type {
  LimitProblem,
  ScoringLimits,
  ScoringParameters,
  SettableLimits,
} from '@loomtiq/quality';
import { fourPointParamsSchema, type FourPointParams } from './four-point-params';

const lotAverageCode = 'lot_average';

/** The code of the limit a band ends at, by the verdict of the band. A failing band ends at none. */
const bandLimitCodes = { pass: 'unit_pass', within_tolerance: 'unit_tolerance' } as const;

type UnitBand = FourPointParams['unitBands'][number];

/** The limit a band's edge is, or null: only the last band of a verdict ends at that verdict's limit. */
function limitCodeOf(unitBands: readonly UnitBand[], band: UnitBand): string | null {
  if (band.verdict === 'fail') {
    return null;
  }
  return unitBands.filter((other) => other.verdict === band.verdict).at(-1) === band
    ? bandLimitCodes[band.verdict]
    : null;
}

function readLimits(parameters: ScoringParameters): ScoringLimits {
  const { unitBands, lotAverageLimit } = fourPointParamsSchema.parse(parameters);
  const bandLimits = unitBands.flatMap((band) => {
    const limitCode = limitCodeOf(unitBands, band);
    return limitCode === null ? [] : [[limitCode, band.upTo]];
  });
  return { ...Object.fromEntries(bandLimits), [lotAverageCode]: lotAverageLimit };
}

function applyLimits(parameters: ScoringParameters, limits: ScoringLimits): ScoringParameters {
  const params = fourPointParamsSchema.parse(parameters);
  return {
    ...params,
    unitBands: params.unitBands.map((band) => {
      const limitCode = limitCodeOf(params.unitBands, band);
      const limit = limitCode === null ? undefined : limits[limitCode];
      return { ...band, upTo: limit ?? band.upTo };
    }),
    lotAverageLimit: limits[lotAverageCode] ?? params.lotAverageLimit,
  };
}

/**
 * The limit a schema problem is about. A band that does not end above the one before it may be a
 * band no one can set; the limit set just below it is then the one to correct.
 */
function limitOfProblem(unitBands: readonly UnitBand[], path: readonly PropertyKey[]): string {
  const [topic, index] = path;
  if (topic !== 'unitBands' || typeof index !== 'number') {
    return lotAverageCode;
  }
  const limitCodes = unitBands.slice(0, index + 1).map((band) => limitCodeOf(unitBands, band));
  return limitCodes.filter((limitCode) => limitCode !== null).at(-1) ?? bandLimitCodes.pass;
}

function refuseLimits(
  parameters: ScoringParameters,
  limits: ScoringLimits,
): readonly LimitProblem[] {
  const known = readLimits(parameters);
  const unknown = Object.keys(limits).filter((limitCode) => !Object.hasOwn(known, limitCode));
  if (unknown.length > 0) {
    return unknown.map((limitCode) => ({ limitCode, message: 'The standard has no such limit.' }));
  }
  const { unitBands } = fourPointParamsSchema.parse(parameters);
  const checked = fourPointParamsSchema.safeParse(applyLimits(parameters, limits));
  return checked.success
    ? []
    : checked.error.issues.map(({ path, message }) => ({
        limitCode: limitOfProblem(unitBands, path),
        message,
      }));
}

/** The two unit limits and the lot limit, which a tenant may set instead of the pack's (ADR-0026). */
export const fourPointLimits: SettableLimits = {
  read: readLimits,
  refuse: refuseLimits,
  apply: applyLimits,
};
