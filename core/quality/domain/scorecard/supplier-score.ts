import type { LotFigures, SupplierQuality } from '@loomtiq/contracts';
import {
  compareDecimal,
  ExactDecimal,
  parseDecimal,
  roundExact,
  subtractDecimal,
  type ExactDecimalValue,
} from '@loomtiq/decimal';
import type { ScorecardPack } from '../pack/scorecard-pack';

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

/** Null without a lot to count: a supplier is not scored on what never happened. */
function shareOf(count: number, total: number): Fraction | null {
  return total === 0
    ? null
    : { numerator: new ExactDecimal(count), denominator: new ExactDecimal(total) };
}

/** Where the average stands between the worst figure (0) and the best (1). */
function headlineShare(average: string | null, { best, worst }: HeadlinePart): Fraction | null {
  if (average === null) {
    return null;
  }
  const range = parseDecimal(best).minus(worst);
  const reached = parseDecimal(average)
    .minus(worst)
    .times(range.isNegative() ? -1 : 1);
  const denominator = range.abs();
  return { numerator: ExactDecimal.min(ExactDecimal.max(reached, 0), denominator), denominator };
}

function shareOfPart(part: ScorePart, { lots, firstPass, headline }: LotFigures): Fraction | null {
  switch (part.figure) {
    case 'first_pass':
      return shareOf(firstPass.passed, firstPass.decided);
    case 'accepted_lots':
      return shareOf(lots.inspected - lots.rejected, lots.inspected);
    case 'headline':
      return headlineShare(headline.average, part);
  }
}

/** Points out of 100. Whole, so that the score a person reads is the one the grade is worked out from. */
function pointsOf({ parts }: SupplierScorecard, figures: LotFigures): string | null {
  const weighed = parts.flatMap((part) => {
    const share = shareOfPart(part, figures);
    return share ? [{ weight: parseDecimal(part.weight), share }] : [];
  });
  if (weighed.length === 0) {
    return null;
  }
  const weights = weighed.reduce((sum, { weight }) => sum.plus(weight), new ExactDecimal(0));
  const earned = weighed.reduce<Fraction>(
    (sum, { weight, share }) => ({
      numerator: sum.numerator
        .times(share.denominator)
        .plus(share.numerator.times(weight).times(sum.denominator)),
      denominator: sum.denominator.times(share.denominator),
    }),
    { numerator: new ExactDecimal(0), denominator: new ExactDecimal(1) },
  );
  const points = earned.numerator.times(100).dividedBy(earned.denominator.times(weights));
  return roundExact(points, 0, 'half-up');
}

/** The score of one supplier in one period. A part without data is left out and the other weights are scaled. */
export function supplierScoreOf(
  scorecard: SupplierScorecard,
  figures: LotFigures,
): SupplierScore | null {
  const points = pointsOf(scorecard, figures);
  const band = scorecard.bands.find(
    ({ from }) => points !== null && compareDecimal(points, from) >= 0,
  );
  return points === null || !band ? null : { value: points, grade: band.label };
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
  if (!left.score || !right.score) {
    return Number(!left.score) - Number(!right.score) || byCode;
  }
  return compareDecimal(right.score.value, left.score.value) || byCode;
}
