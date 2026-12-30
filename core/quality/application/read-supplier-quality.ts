import {
  supplierQualityQuerySchema,
  supplierQualitySchema,
  type LotFigures,
  type SupplierQuality,
} from '@loomtiq/contracts';
import { meanOf } from '../domain/mean';
import {
  byScore,
  scoreTrendOf,
  supplierScoreOf,
  type SupplierScorecard,
} from '../domain/scorecard/supplier-score';
import { NO_FIGURES, sumOfFigures, type SupplierPeriodFigures } from '../domain/supplier-period';
import { supplierQualityPeriodOf } from '../domain/supplier-quality-period';
import { findSupplierFigures, type StoredSupplierFigures } from '../infra/supplier-period-queries';
import { headlineMeasureOf } from './headline-measure';
import { parseQuery } from './parse-query';
import type { NamedRecord } from './ports';
import { inTenantScope, type QualityReader } from './read-worklist';

function lotFiguresOf(stored: SupplierPeriodFigures): LotFigures {
  return {
    lots: { inspected: stored.lotsInspected, rejected: stored.lotsRejected },
    firstPass: { passed: stored.lotsPassedFirstTime, decided: stored.lotsDecided },
    headline: {
      average: meanOf(stored.scoreTotal, stored.lotsScored),
      scoredLots: stored.lotsScored,
    },
  };
}

type SupplierRow = SupplierQuality['suppliers'][number];
type BothPeriods = Pick<StoredSupplierFigures, 'current' | 'previous'>;

const comparedFiguresOf = ({ current, previous }: BothPeriods) => ({
  current: lotFiguresOf(current),
  previous: lotFiguresOf(previous),
});

const hasLots = ({ current, previous }: BothPeriods) =>
  current.lotsInspected + previous.lotsInspected > 0;

function scoreAndTrendOf(
  scorecard: SupplierScorecard | undefined,
  { current, previous }: BothPeriods,
): Pick<SupplierRow, 'score' | 'trend'> {
  if (!scorecard) {
    return { score: null, trend: null };
  }
  const score = supplierScoreOf(scorecard, current);
  return { score, trend: scoreTrendOf(scorecard, score, supplierScoreOf(scorecard, previous)) };
}

function supplierRowOf(
  stored: StoredSupplierFigures,
  supplier: NamedRecord | undefined,
  scorecard: SupplierScorecard | undefined,
): SupplierRow {
  const { supplierId } = stored;

  return {
    supplier: {
      id: supplierId,
      code: supplier?.code ?? supplierId,
      name: supplier?.name ?? supplierId,
    },
    figures: comparedFiguresOf(stored),
    ...scoreAndTrendOf(scorecard, stored),
  };
}

/** The earliest of these months; null without one. */
const earliestOf = (months: readonly (string | null)[]) =>
  months.filter((month) => month !== null).sort()[0] ?? null;

/** Months before the first figure are not months without lots, so no score is compared with them. */
const withoutTrend = (row: SupplierRow): SupplierRow => ({ ...row, trend: null });

/** How the lots of each supplier did in the months asked for, beside as many months before. */
export async function readSupplierQuality(
  reader: QualityReader,
  rawQuery: unknown,
  businessDate: string,
): Promise<SupplierQuality> {
  const { months } = parseQuery(supplierQualityQuerySchema, rawQuery);
  const period = supplierQualityPeriodOf(months, businessDate);
  const headlineMeasure = headlineMeasureOf(reader.ports);
  const scorecard = reader.ports.scorecard?.();
  return inTenantScope(reader, async (tx) => {
    const stored = await findSupplierFigures(tx, reader.branchId, {
      period,
      measureCode: headlineMeasure?.code ?? null,
    });
    const withLots = stored.filter(hasLots);
    const suppliers = await reader.ports.lookupSuppliers(
      tx,
      withLots.map(({ supplierId }) => supplierId),
    );
    const noLots: BothPeriods = { current: NO_FIGURES, previous: NO_FIGURES };
    const total = withLots.reduce(
      (sum, figures) => ({
        current: sumOfFigures(sum.current, figures.current),
        previous: sumOfFigures(sum.previous, figures.previous),
      }),
      noLots,
    );
    const rows = withLots
      .map((figures) => supplierRowOf(figures, suppliers.get(figures.supplierId), scorecard))
      .sort(byScore);
    const figuresStartOn = earliestOf(stored.map(({ firstMonth }) => firstMonth));
    const isComparable = figuresStartOn !== null && figuresStartOn <= period.previousStartsOn;
    return supplierQualitySchema.parse({
      period,
      figuresStartOn,
      headlineMeasure,
      total: comparedFiguresOf(total),
      suppliers: isComparable ? rows : rows.map(withoutTrend),
    });
  });
}
