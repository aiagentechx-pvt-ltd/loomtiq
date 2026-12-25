import type { z } from 'zod';
import type { inspectionVerdicts } from '@loomtiq/contracts';

/** A value that can sit in a pack file or in stored parameters. */
export type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type ScoringParameters = { readonly [key: string]: JsonValue };

export type InspectionVerdict = (typeof inspectionVerdicts)[number];

/** One measurement of the unit being scored: a characteristic's code and its quantity as a decimal string. */
export interface UnitMeasurement {
  readonly characteristicCode: string;
  readonly value: string;
  readonly unit: string;
}

/** One defect of the unit being scored. Voided defects are left out before scoring. */
export interface UnitDefect {
  readonly defectCode: string;
  readonly severityClassCode: string;
  readonly zoneCode: string | null;
}

/** A named figure with its value as a decimal string, already rounded as the method decides. */
export interface ScoredMeasure {
  readonly code: string;
  readonly value: string;
  /** The limit the figure was judged against, as a decimal string. Absent when it has none, or when the method gives one only for a figure outside it. */
  readonly limit?: string;
}

export interface ScoreResult {
  readonly measures: readonly ScoredMeasure[];
  readonly grade: string | null;
  readonly verdict: InspectionVerdict;
}

export interface ScoreUnitInput {
  readonly parameters: ScoringParameters;
  readonly measurements: readonly UnitMeasurement[];
  readonly defects: readonly UnitDefect[];
}

export interface ScoreLotInput {
  readonly parameters: ScoringParameters;
  /** The scores of the finished units only. */
  readonly unitScores: readonly ScoreResult[];
}

/** Limits by code, each a decimal string. */
export type ScoringLimits = Readonly<Record<string, string>>;

export interface LimitProblem {
  readonly limitCode: string;
  readonly message: string;
}

/** The limits among a method's parameters that a tenant may set instead of the pack's. */
export interface SettableLimits {
  /** The limits the parameters hold, which stand until a tenant sets its own. */
  readonly read: (parameters: ScoringParameters) => ScoringLimits;
  /** What is wrong with these limits in place of the parameters' own. Empty when nothing is. */
  readonly problemsWith: (
    parameters: ScoringParameters,
    limits: ScoringLimits,
  ) => readonly LimitProblem[];
  /** The parameters with these limits in place. A limit left out keeps the parameters' own. */
  readonly apply: (parameters: ScoringParameters, limits: ScoringLimits) => ScoringParameters;
}

/**
 * A scoring method is a pure function of its input: no database, no clock, and the same figures
 * whatever the order of the defects.
 */
export interface ScoringMethod {
  readonly key: string;
  readonly version: number;
  readonly parametersSchema: z.ZodType<ScoringParameters>;
  readonly scoreUnit: (input: ScoreUnitInput) => ScoreResult;
  readonly scoreLot: (input: ScoreLotInput) => ScoreResult;
  /** Absent when a tenant can set none. */
  readonly settableLimits?: SettableLimits;
}

/** A method needs characteristics the unit has no measurement for. */
export class MissingCharacteristicsError extends Error {
  readonly code = 'missing_characteristics';

  constructor(
    readonly methodKey: string,
    readonly characteristicCodes: readonly string[],
  ) {
    super(
      `Scoring method "${methodKey}" needs a measurement for: ${characteristicCodes.join(', ')}.`,
    );
  }
}
