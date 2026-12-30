import type { SupplierQuality } from '@loomtiq/contracts';
import {
  compareDecimal,
  ExactDecimal,
  parseDecimal,
  roundExact,
  subtractDecimal,
  type ExactDecimalValue,
} from '@loomtiq/decimal';
import type { ScorecardPack } from '../pack/scorecard-pack';
import type { SupplierPeriodFigures } from '../supplier-period';

type ScorePart = ScorecardPack['parts'][number];
type HeadlinePart = Extract<ScorePart, { figure: 'headline' }>;
type SupplierRow = SupplierQuality['suppliers'][number];
type SupplierScore = NonNullable<SupplierRow['score']>;

/** The pack's scorecard with the words of its bands, the best band first. */
export interface SupplierScorecard {
  readonly parts: readonly ScorePart[];
  readonly bands: readonly { readonly from: string; readonly label: string }[];
  readonly trendMargin: string;
}

/** Kept as two figures: dividing each part would round it, and the order of the parts would then count. */
interface Fraction {
  readonly numerator: ExactDecimalValue;
  readonly denominator: ExactDecimalValue;
}

const NOTHING: Fraction = { numerator: new ExactDecimal(0), denominator: new ExactDecimal(1) };

function addFractions(left: Fraction, right: Fraction): Fraction {
  return {
    numerator: left.numerator
      .times(right.denominator)
      .plus(right.numerator.times(left.denominator)),
    denominator: left.denominator.times(right.denominator),
  };
}

function shareOf(count: number, total: number): Fraction {
  return { numerator: new ExactDecimal(count), denominator: new ExactDecimal(total) };
}

/**
 * Where the average stands between the worst figure (0) and the best (1). It takes the total and
 * the number of lots, because the average that is shown is already rounded.
 */
function headlineShare(
  { scoreTotal, lotsScored }: SupplierPeriodFigures,
  { best, worst }: HeadlinePart,
): Fraction {
  const range = parseDecimal(best).minus(worst);
  const fromWorst = parseDecimal(scoreTotal).minus(parseDecimal(worst).times(lotsScored));
  const reached = range.isNegative() ? fromWorst.negated() : fromWorst;
  const denominator = range.abs().times(lotsScored);
  return { numerator: ExactDecimal.min(ExactDecimal.max(reached, 0), denominator), denominator };
}

/** Null without a lot to count: a supplier is not scored on what never happened. */
function shareOfPart(part: ScorePart, figures: SupplierPeriodFigures): Fraction | null {
  const { lotsInspected, lotsRejected, lotsDecided, lotsPassedFirstTime, lotsScored } = figures;
  switch (part.figure) {
    case 'first_pass':
      return lotsDecided === 0 ? null : shareOf(lotsPassedFirstTime, lotsDecided);
    case 'accepted_lots':
      return lotsInspected === 0 ? null : shareOf(lotsInspected - lotsRejected, lotsInspected);
    case 'headline':
      return lotsScored === 0 ? null : headlineShare(figures, part);
  }
}

/** Points out of 100. Whole, so that the score a person reads is the one the grade is worked out from. */
function pointsOf({ parts }: SupplierScorecard, figures: SupplierPeriodFigures): string | null {
  const weighed = parts.flatMap((part) => {
    const share = shareOfPart(part, figures);
    return share ? [{ weight: parseDecimal(part.weight), share }] : [];
  });
  if (weighed.length === 0) {
    return null;
  }
  const weights = weighed.reduce((sum, { weight }) => sum.plus(weight), new ExactDecimal(0));
  const { numerator, denominator } = weighed
    .map(({ weight, share }) => ({ ...share, numerator: share.numerator.times(weight) }))
    .reduce(addFractions, NOTHING);
  return roundExact(numerator.times(100).dividedBy(denominator.times(weights)), 0, 'half-up');
}

/** The score of one supplier in one period. A part without data is left out and the other weights are scaled. */
export function supplierScoreOf(
  scorecard: SupplierScorecard,
  figures: SupplierPeriodFigures,
): SupplierScore | null {
  const points = pointsOf(scorecard, figures);
  if (points === null) {
    return null;
  }
  // The pack check makes the lowest band start at 0, so every score has a band.
  const band = scorecard.bands.find(({ from }) => compareDecimal(points, from) >= 0);
  return band ? { value: points, grade: band.label } : null;
}

/** How the score moved since the period before. Null when one of the two is missing. */
export function scoreTrendOf(
  { trendMargin }: SupplierScorecard,
  current: SupplierScore | null,
  previous: SupplierScore | null,
): SupplierRow['trend'] {
  if (!current || !previous) {
    return null;
  }
  if (compareDecimal(subtractDecimal(current.value, previous.value), trendMargin) >= 0) {
    return 'improving';
  }
  return compareDecimal(subtractDecimal(previous.value, current.value), trendMargin) >= 0
    ? 'worsening'
    : 'steady';
}

/** The best score first, then the suppliers without one, each by supplier code. */
export function byScore(left: SupplierRow, right: SupplierRow): number {
  const byCode = left.supplier.code < right.supplier.code ? -1 : 1;
  if (left.score && right.score) {
    return compareDecimal(right.score.value, left.score.value) || byCode;
  }
  if (!left.score && !right.score) {
    return byCode;
  }
  return left.score ? -1 : 1;
}
