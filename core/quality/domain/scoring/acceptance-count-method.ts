import { addDecimal, compareDecimal, roundDecimal } from '@loomtiq/decimal';
import {
  acceptanceCountParamsSchema,
  type AcceptanceCountParams,
  type ClassNumbers,
} from './acceptance-count-params';
import type {
  InspectionVerdict,
  ScoredMeasure,
  ScoreLotInput,
  ScoreResult,
  ScoreUnitInput,
  ScoringMethod,
} from './method';
import { worstOf } from './worst-verdict';

export const acceptanceCountKey = 'acceptance_count';

const NO_DEFECTS = '0';
const COUNT_DECIMALS = 0;

/** Defects of one severity class, as a decimal string. */
interface ClassCount {
  readonly classCode: string;
  readonly count: string;
}

function judge(count: string, { accept, reject }: ClassNumbers): InspectionVerdict {
  if (compareDecimal(count, String(accept)) <= 0) {
    return 'pass';
  }
  return compareDecimal(count, String(reject)) >= 0 ? 'fail' : 'within_tolerance';
}

function totalByClassOf(
  classes: AcceptanceCountParams['classes'],
  counts: readonly ClassCount[],
): ReadonlyMap<string, string> {
  const totalByClass = new Map<string, string>();
  for (const { classCode, count } of counts) {
    if (!Object.hasOwn(classes, classCode)) {
      throw new RangeError(
        `Severity class "${classCode}" has no accept and reject numbers in the ${acceptanceCountKey} parameters.`,
      );
    }
    totalByClass.set(classCode, addDecimal(totalByClass.get(classCode) ?? NO_DEFECTS, count));
  }
  return totalByClass;
}

/** Judges the total of each class. The worst class decides. */
function scoreCounts(
  classes: AcceptanceCountParams['classes'],
  counts: readonly ClassCount[],
): ScoreResult {
  const totalByClass = totalByClassOf(classes, counts);
  const judged = Object.entries(classes).map(([classCode, numbers]) => {
    const total = totalByClass.get(classCode) ?? NO_DEFECTS;
    const verdict = judge(total, numbers);
    const measure: ScoredMeasure = {
      code: classCode,
      // A stored count comes back with the decimals of its column.
      value: roundDecimal(total, COUNT_DECIMALS, 'half-up'),
      ...(verdict === 'pass' ? {} : { limit: String(numbers.accept) }),
    };
    return { verdict, measure };
  });
  return {
    measures: judged.map(({ measure }) => measure),
    grade: null,
    verdict: worstOf(judged.map(({ verdict }) => verdict)),
  };
}

function scoreUnit({ parameters, defects }: ScoreUnitInput): ScoreResult {
  const { classes } = acceptanceCountParamsSchema.parse(parameters);
  return scoreCounts(
    classes,
    defects.map(({ severityClassCode }) => ({ classCode: severityClassCode, count: '1' })),
  );
}

function scoreLot({ parameters, unitScores }: ScoreLotInput): ScoreResult {
  if (unitScores.length === 0) {
    throw new RangeError(`The ${acceptanceCountKey} lot result needs at least one finished unit.`);
  }
  const { classes } = acceptanceCountParamsSchema.parse(parameters);
  return scoreCounts(
    classes,
    unitScores.flatMap(({ measures }) =>
      measures.map(({ code, value }) => ({ classCode: code, count: value })),
    ),
  );
}

/**
 * Counts the defects of each severity class over the whole lot. Up to the accept number passes and
 * from the reject number on fails; a count between them is flagged for a person to decide.
 */
export const acceptanceCountMethod: ScoringMethod = {
  key: acceptanceCountKey,
  version: 1,
  parametersSchema: acceptanceCountParamsSchema,
  scoreUnit,
  scoreLot,
};
