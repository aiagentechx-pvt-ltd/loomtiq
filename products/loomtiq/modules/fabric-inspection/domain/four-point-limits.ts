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

/** The code of the limit the band at `index` ends at, or null: the last band of a verdict ends at its limit. */
function limitCodeAt(unitBands: readonly UnitBand[], index: number): string | null {
  const verdict = unitBands[index]?.verdict;
  if (verdict === undefined || verdict === 'fail') {
    return null;
  }
  const laterBands = unitBands.slice(index + 1);
  return laterBands.some((band) => band.verdict === verdict) ? null : bandLimitCodes[verdict];
}

function readLimits(parameters: ScoringParameters): ScoringLimits {
  const { unitBands, lotAverageLimit } = fourPointParamsSchema.parse(parameters);
  const bandLimits = unitBands.flatMap((band, index) => {
    const limitCode = limitCodeAt(unitBands, index);
    return limitCode === null ? [] : [[limitCode, band.upTo]];
  });
  return { ...Object.fromEntries(bandLimits), [lotAverageCode]: lotAverageLimit };
}

function applyLimits(parameters: ScoringParameters, limits: ScoringLimits): ScoringParameters {
  const params = fourPointParamsSchema.parse(parameters);
  return {
    ...params,
    unitBands: params.unitBands.map((band, index) => {
      const limitCode = limitCodeAt(params.unitBands, index);
      const limit = limitCode === null ? undefined : limits[limitCode];
      return { ...band, upTo: limit ?? band.upTo };
    }),
    lotAverageLimit: limits[lotAverageCode] ?? params.lotAverageLimit,
  };
}

/**
 * The limit to correct for a schema problem. The pack's own bands rise, so a band problem comes from
 * a limit that was set at that band or below it.
 */
function limitToCorrect(
  path: readonly PropertyKey[],
  unitBands: readonly UnitBand[],
  limits: ScoringLimits,
): string {
  const [topic, bandIndex] = path;
  if (topic !== 'unitBands' || typeof bandIndex !== 'number') {
    return lotAverageCode;
  }
  const limitCode = unitBands
    .slice(0, bandIndex + 1)
    .map((_band, index) => limitCodeAt(unitBands, index))
    .filter((code) => code !== null && Object.hasOwn(limits, code))
    .at(-1);
  if (!limitCode) {
    throw new Error(`Unit band ${bandIndex} does not fit, and no limit was set at or below it.`);
  }
  return limitCode;
}

function problemsWith(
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
        limitCode: limitToCorrect(path, unitBands, limits),
        message,
      }));
}

/** The two unit limits and the lot limit, which a tenant may set instead of the pack's (ADR-0026). */
export const fourPointLimits: SettableLimits = {
  read: readLimits,
  problemsWith,
  apply: applyLimits,
};
