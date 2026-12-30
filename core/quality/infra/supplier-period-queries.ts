import { and, eq, gte, lt, min, sql, type SQL } from 'drizzle-orm';
import type { SupplierQualityPeriod } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { SupplierPeriodFigures } from '../domain/supplier-period';
import { supplierPeriodStat } from './supplier-period-schema';

export interface StoredSupplierFigures {
  readonly supplierId: string;
  /** The supplier's first month with a figure, in or before the two periods. */
  readonly firstMonth: string | null;
  readonly current: SupplierPeriodFigures;
  readonly previous: SupplierPeriodFigures;
}

type LotCount = (typeof supplierPeriodStat)[Exclude<keyof SupplierPeriodFigures, 'scoreTotal'>];

const lotsWhere = (lots: LotCount, condition: SQL | undefined) =>
  sql<number>`coalesce(sum(${lots}) filter (where ${condition}), 0)::int`.mapWith(Number);

/** The figures of the months in `inPeriod`. Only rows of the headline measure add to the scores. */
function figuresWhere(inPeriod: SQL | undefined, measureCode: string | null) {
  const stat = supplierPeriodStat;
  const ofMeasure = measureCode === null ? sql`false` : eq(stat.headlineMeasureCode, measureCode);
  const scored = and(inPeriod, ofMeasure);
  return {
    lotsInspected: lotsWhere(stat.lotsInspected, inPeriod),
    lotsRejected: lotsWhere(stat.lotsRejected, inPeriod),
    lotsDecided: lotsWhere(stat.lotsDecided, inPeriod),
    lotsPassedFirstTime: lotsWhere(stat.lotsPassedFirstTime, inPeriod),
    lotsScored: lotsWhere(stat.lotsScored, scored),
    scoreTotal: sql<string>`coalesce(sum(${stat.scoreTotal}) filter (where ${scored}), 0)::text`,
  };
}

/** Every supplier of the branch with a figure in any month, in one statement, in no order. */
export function findSupplierFigures(
  tx: AppDatabase,
  branchId: string,
  {
    period: { startsOn, previousStartsOn },
    measureCode,
  }: { readonly period: SupplierQualityPeriod; readonly measureCode: string | null },
): Promise<StoredSupplierFigures[]> {
  const { month } = supplierPeriodStat;
  return tx
    .select({
      supplierId: supplierPeriodStat.supplierId,
      firstMonth: min(month),
      current: figuresWhere(gte(month, startsOn), measureCode),
      previous: figuresWhere(and(gte(month, previousStartsOn), lt(month, startsOn)), measureCode),
    })
    .from(supplierPeriodStat)
    .where(eq(supplierPeriodStat.branchId, branchId))
    .groupBy(supplierPeriodStat.supplierId);
}
