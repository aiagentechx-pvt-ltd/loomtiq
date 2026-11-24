import { and, eq, gte, lte } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { fiscalPeriod, fiscalYear } from '../../infra/schema';
import { assertBusinessDate } from '../domain/calendar';
import { PeriodError } from '../domain/errors';
import { assertPostable, type PeriodStatus } from '../domain/status';

export interface ResolvedPeriod {
  readonly id: string;
  readonly companyId: string;
  readonly fiscalYearId: string;
  readonly fiscalYearLabel: string;
  /** Calendar year in which the fiscal year ends. */
  readonly fiscalYearEndYear: number;
  readonly periodNo: number;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly status: PeriodStatus;
}

/**
 * The regular period of `companyId` that contains `documentDate`
 * (`YYYY-MM-DD`). No fiscal year has to be chosen first. With `lock: 'share'`
 * the period row is locked `FOR SHARE` until the caller's transaction ends
 * and the status is read under that lock.
 */
export async function resolvePeriod(
  tx: AppDatabase,
  companyId: string,
  documentDate: string,
  options: { readonly lock?: 'share' } = {},
): Promise<ResolvedPeriod> {
  assertBusinessDate(documentDate);
  const rows = await tx
    .select({
      id: fiscalPeriod.id,
      companyId: fiscalPeriod.companyId,
      fiscalYearId: fiscalPeriod.fiscalYearId,
      fiscalYearLabel: fiscalYear.label,
      fiscalYearEndsOn: fiscalYear.endsOn,
      periodNo: fiscalPeriod.periodNo,
      startsOn: fiscalPeriod.startsOn,
      endsOn: fiscalPeriod.endsOn,
      status: fiscalPeriod.status,
    })
    .from(fiscalPeriod)
    .innerJoin(fiscalYear, eq(fiscalYear.id, fiscalPeriod.fiscalYearId))
    .where(
      and(
        eq(fiscalPeriod.companyId, companyId),
        eq(fiscalPeriod.periodKind, 'regular'),
        lte(fiscalPeriod.startsOn, documentDate),
        gte(fiscalPeriod.endsOn, documentDate),
      ),
    );
  const row = rows[0];
  if (!row) {
    throw new PeriodError('no_period', 'No fiscal period covers that date.');
  }
  let status = row.status;
  if (options.lock === 'share') {
    // The status is read again under the lock: a close may have committed since the lookup.
    const [locked] = await tx
      .select({ status: fiscalPeriod.status })
      .from(fiscalPeriod)
      .where(eq(fiscalPeriod.id, row.id))
      .for('share');
    status = locked?.status ?? status;
  }
  return {
    id: row.id,
    companyId: row.companyId,
    fiscalYearId: row.fiscalYearId,
    fiscalYearLabel: row.fiscalYearLabel,
    fiscalYearEndYear: Number(row.fiscalYearEndsOn.slice(0, 4)),
    periodNo: row.periodNo,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    status: status as PeriodStatus,
  };
}

/**
 * For a posting transaction: resolve the period, hold a share lock on it, then
 * refuse a closed period, or a soft-closed one unless `allowSoftClosed`. Closing
 * a period updates its row, so a close waits for postings in flight and a
 * posting that starts later sees the new status.
 */
export async function lockPostingPeriod(
  tx: AppDatabase,
  input: { companyId: string; documentDate: string; allowSoftClosed: boolean },
): Promise<ResolvedPeriod> {
  const period = await resolvePeriod(tx, input.companyId, input.documentDate, { lock: 'share' });
  assertPostable(period, { allowSoftClosed: input.allowSoftClosed });
  return period;
}
