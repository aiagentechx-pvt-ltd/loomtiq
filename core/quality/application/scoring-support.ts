import { captureErrors, inspectionVerdicts, type InspectionStandard } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { z } from 'zod';
import {
  MissingCharacteristicsError,
  type ScoreResult,
  type ScoringMethod,
  type ScoringParameters,
  type UnitDefect,
  type UnitMeasurement,
} from '../domain/scoring/method';
import { UnknownScoringMethodError } from '../domain/scoring/registry';
import {
  findCurrentLines,
  type InspectionToScore,
  type NewResultMeasure,
  type StoredUnitScore,
} from '../infra/result-repository';
import { CaptureRefusal } from './capture-support';
import type { QualityPorts } from './ports';

export type ScoringPorts = Pick<QualityPorts, 'standards' | 'scoringMethods'>;

/** The method an inspection was started with, and the parameters it was judged by. */
export interface InspectionScoring {
  readonly method: ScoringMethod;
  readonly parameters: ScoringParameters;
  readonly standard: InspectionStandard;
}

const verdictSchema = z.enum(inspectionVerdicts);

function scoringMethodChanged(): CaptureRefusal {
  return new CaptureRefusal(captureErrors.scoringMethodChanged, 'scoringMethod');
}

/** A missing port is the host's wiring mistake, not the user's. */
function standardOf({ standards }: ScoringPorts, standardCode: string): InspectionStandard {
  if (!standards) {
    throw new Error('Finishing needs the standards port, and the host did not wire it.');
  }
  const listed = standards().find((entry) => entry.standard.code === standardCode);
  if (!listed) {
    throw new Error(`The inspection names standard ${standardCode}, which the host does not list.`);
  }
  return listed.standard;
}

/**
 * The registered method of the inspection's key, which must still be at the stored version, with
 * the parameters the inspection stored (ADR-0026 D4), not the pack's current ones.
 */
export function scoringOf(
  ports: ScoringPorts,
  run: Pick<InspectionToScore, 'standardCode' | 'methodKey' | 'methodVersion' | 'paramsSnapshot'>,
): InspectionScoring {
  const { scoringMethods } = ports;
  if (!scoringMethods) {
    throw new Error('Finishing needs the scoringMethods port, and the host did not wire it.');
  }
  const standard = standardOf(ports, run.standardCode);
  let method: ScoringMethod;
  try {
    method = scoringMethods.get(run.methodKey);
  } catch (error) {
    if (error instanceof UnknownScoringMethodError) {
      throw scoringMethodChanged();
    }
    throw error;
  }
  if (method.version !== run.methodVersion) {
    throw scoringMethodChanged();
  }
  const stored: unknown = JSON.parse(run.paramsSnapshot);
  return { method, parameters: method.parametersSchema.parse(stored), standard };
}

function missingMeasurements(codes: readonly string[]): CaptureRefusal {
  return new CaptureRefusal(captureErrors.measurementsMissing, 'inspectionUnitId', codes);
}

/** A unit's current lines, as the method reads them. */
export interface UnitLines {
  readonly measurements: readonly UnitMeasurement[];
  readonly defects: readonly UnitDefect[];
}

/**
 * Scores a unit from lines already read. The score is null while a required characteristic has no
 * current line, or the method needs one the standard does not mark required; `missing` names them.
 */
export function scoreLines(
  scoring: InspectionScoring,
  lines: UnitLines,
): { score: ScoreResult | null; missing: readonly string[] } {
  const recorded = new Set(lines.measurements.map((line) => line.characteristicCode));
  const missing = scoring.standard.characteristics
    .filter((characteristic) => characteristic.required && !recorded.has(characteristic.code))
    .map((characteristic) => characteristic.code);
  if (missing.length > 0) {
    return { score: null, missing };
  }
  try {
    return {
      score: scoring.method.scoreUnit({ parameters: scoring.parameters, ...lines }),
      missing: [],
    };
  } catch (error) {
    if (error instanceof MissingCharacteristicsError) {
      return { score: null, missing: error.characteristicCodes };
    }
    throw error;
  }
}

/** Scores a unit from its current lines. A required characteristic with no current line is refused by name. */
export async function scoreUnit(
  tx: AppDatabase,
  scoring: InspectionScoring,
  unitId: string,
): Promise<ScoreResult> {
  const { score, missing } = scoreLines(scoring, await findCurrentLines(tx, unitId));
  if (!score) {
    throw missingMeasurements(missing);
  }
  return score;
}

/** Scores the lot from the finished units' stored figures, never from their lines. */
export function scoreLot(
  scoring: InspectionScoring,
  storedScores: readonly StoredUnitScore[],
): ScoreResult {
  return scoring.method.scoreLot({
    parameters: scoring.parameters,
    unitScores: storedScores.map((stored) => ({
      measures: stored.measures.map(({ code, value, limitValue }) => ({
        code,
        value,
        ...(limitValue === null ? {} : { limit: limitValue }),
      })),
      grade: stored.grade,
      verdict: verdictSchema.parse(stored.verdict),
    })),
  });
}

/** The figures of a score with the decimals the standard shows them in. */
export function measuresOf(standard: InspectionStandard, score: ScoreResult): NewResultMeasure[] {
  return score.measures.map((measure) => {
    const listed = standard.measures.find((entry) => entry.code === measure.code);
    if (!listed) {
      throw new Error(
        `The method returned measure ${measure.code}, which standard ${standard.code} does not list.`,
      );
    }
    return {
      code: measure.code,
      value: measure.value,
      decimals: listed.decimals,
      limitValue: measure.limit ?? null,
    };
  });
}
