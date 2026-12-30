import {
  qualityTrendQuerySchema,
  qualityTrendSchema,
  supplierQualityLimits,
  type QualityTrend,
} from '@loomtiq/contracts';
import { addDecimal } from '@loomtiq/decimal';
import { weekStartOf, weekStartsOf } from '@loomtiq/periods';
import { meanOf } from '../domain/mean';
import { supplierQualityPeriodOf } from '../domain/supplier-quality-period';
import {
  countDefects,
  findNewestLimit,
  findScoredDays,
  type CountedDefect,
  type ScoredDay,
} from '../infra/quality-trend-queries';
import { headlineMeasureOf } from './headline-measure';
import { parseQuery } from './parse-query';
import type { QualityPorts } from './ports';
import { inTenantScope, type QualityReader } from './read-worklist';

/** The mean of the lots of each week. A week without a scored lot has none. */
function weeklyMeans(
  weekStarts: readonly string[],
  days: readonly ScoredDay[],
): QualityTrend['weeks'] {
  return weekStarts.map((weekStartsOn) => {
    const daysOfWeek = days.filter((day) => weekStartOf(day.businessDate) === weekStartsOn);
    const lots = daysOfWeek.reduce((sum, day) => sum + day.lots, 0);
    const total = daysOfWeek.reduce((sum, day) => addDecimal(sum, day.total), '0');
    return { weekStartsOn, average: meanOf(total, lots) };
  });
}

/** Names the most frequent defects; two that are as frequent come by code. */
function defectShares(
  counted: readonly CountedDefect[],
  { defectCatalogue }: Pick<QualityPorts, 'defectCatalogue'>,
): QualityTrend['defects'] {
  const labels = new Map(defectCatalogue?.().defects.map(({ code, label }) => [code, label]));
  const byFrequency = [...counted].sort(
    (left, right) => right.defects - left.defects || (left.code < right.code ? -1 : 1),
  );
  const largest = byFrequency.slice(0, supplierQualityLimits.largestDefects);
  const others = byFrequency.slice(supplierQualityLimits.largestDefects);
  const sumOf = (defects: readonly CountedDefect[]) =>
    defects.reduce((sum, defect) => sum + defect.defects, 0);
  return {
    total: sumOf(counted),
    // A defect that a newer pack no longer lists keeps its code as its name.
    largest: largest.map(({ code, defects }) => ({
      code,
      label: labels.get(code) ?? code,
      defects,
    })),
    other: sumOf(others),
  };
}

/**
 * How the headline figure of the branch's incoming lots moved over the last weeks, and their most
 * frequent defects in the months asked for, of one supplier or of all.
 */
export async function readQualityTrend(
  reader: QualityReader,
  rawQuery: unknown,
  businessDate: string,
): Promise<QualityTrend> {
  const { months, supplierId } = parseQuery(qualityTrendQuerySchema, rawQuery);
  const weekStarts = weekStartsOf(businessDate, supplierQualityLimits.trendWeeks);
  const [firstWeek = businessDate] = weekStarts;
  const { startsOn } = supplierQualityPeriodOf(months, businessDate);
  const headlineMeasure = headlineMeasureOf(reader.ports);
  const lotsFrom = (from: string) => ({ branchId: reader.branchId, supplierId, from });
  return inTenantScope(reader, async (tx) => {
    const trendLots = lotsFrom(firstWeek);
    const days = headlineMeasure ? await findScoredDays(tx, trendLots, headlineMeasure.code) : [];
    return qualityTrendSchema.parse({
      headlineMeasure,
      weeks: weeklyMeans(weekStarts, days),
      limit: headlineMeasure ? await findNewestLimit(tx, trendLots, headlineMeasure.code) : null,
      defects: defectShares(await countDefects(tx, lotsFrom(startsOn)), reader.ports),
    });
  });
}
