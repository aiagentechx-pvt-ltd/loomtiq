import { and, asc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { insertFiscalPeriods, insertFiscalYear, setPeriodStatus } from '../../infra/repository';
import { fiscalPeriod } from '../../infra/schema';
import { buildMonthlyFiscalYear } from '../domain/calendar';
import { PeriodError } from '../domain/errors';
import { assertTransition, type PeriodRights, type PeriodStatus } from '../domain/status';

export interface CreateFiscalYearInput {
  readonly tenantId: string;
  readonly companyId: string;
  readonly actorId: string;
  /** 1 to 12. April is 4. */
  readonly startMonth: number;
  /** Calendar year in which the fiscal year starts. */
  readonly startYear: number;
}

export interface CreatedFiscalYear {
  readonly id: string;
  readonly label: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly periodIds: readonly string[];
}

/**
 * Inserts a fiscal year and its twelve monthly periods, all open, in the
 * caller's transaction. The database refuses a year that overlaps another one
 * of the company (`period_overlap`) or repeats a label or start
 * (`fiscal_year_exists`). That error aborts the transaction, which must be
 * rolled back.
 */
export async function createFiscalYear(
  tx: AppDatabase,
  input: CreateFiscalYearInput,
): Promise<CreatedFiscalYear> {
  const draft = buildMonthlyFiscalYear(input.startMonth, input.startYear);
  const owner = {
    tenantId: input.tenantId,
    companyId: input.companyId,
    createdBy: input.actorId,
    updatedBy: input.actorId,
  };
  try {
    const year = await insertFiscalYear(tx, {
      ...owner,
      calendarType: 'monthly',
      label: draft.label,
      startsOn: draft.startsOn,
      endsOn: draft.endsOn,
    });
    if (!year) {
      throw new Error('Fiscal year insert returned no row.');
    }
    const periods = await insertFiscalPeriods(
      tx,
      draft.periods.map((period) => ({
        ...owner,
        fiscalYearId: year.id,
        periodNo: period.periodNo,
        startsOn: period.startsOn,
        endsOn: period.endsOn,
      })),
    );
    return {
      id: year.id,
      label: draft.label,
      startsOn: draft.startsOn,
      endsOn: draft.endsOn,
      periodIds: periods.sort((a, b) => a.periodNo - b.periodNo).map((period) => period.id),
    };
  } catch (error) {
    throw translateDatabaseError(error);
  }
}

export interface PeriodRow {
  readonly id: string;
  readonly periodNo: number;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly status: PeriodStatus;
}

export async function listPeriods(tx: AppDatabase, fiscalYearId: string): Promise<PeriodRow[]> {
  const rows = await tx
    .select({
      id: fiscalPeriod.id,
      periodNo: fiscalPeriod.periodNo,
      startsOn: fiscalPeriod.startsOn,
      endsOn: fiscalPeriod.endsOn,
      status: fiscalPeriod.status,
    })
    .from(fiscalPeriod)
    .where(and(eq(fiscalPeriod.fiscalYearId, fiscalYearId), eq(fiscalPeriod.periodKind, 'regular')))
    .orderBy(asc(fiscalPeriod.periodNo));
  return rows.map((row) => ({ ...row, status: row.status as PeriodStatus }));
}

/**
 * Moves one period to `to`. The row is locked `FOR UPDATE` first, so the move
 * waits for postings holding the share lock and the status checked is current.
 * `rights` is how the caller says what the acting user may do.
 */
export async function transitionPeriod(
  tx: AppDatabase,
  input: {
    periodId: string;
    to: PeriodStatus;
    actorId: string;
    rights: PeriodRights;
    /** Required to reopen a closed period. */
    reason?: string;
  },
): Promise<void> {
  const [current] = await tx
    .select({ status: fiscalPeriod.status })
    .from(fiscalPeriod)
    .where(eq(fiscalPeriod.id, input.periodId))
    .for('update');
  if (!current) {
    throw new PeriodError('not_found', 'Fiscal period not found.');
  }
  assertTransition(current.status as PeriodStatus, input.to, input.rights, input.reason);
  await setPeriodStatus(tx, { periodId: input.periodId, status: input.to, actorId: input.actorId });
}

/** Maps the exclusion and unique violations raised by this package's tables. */
function translateDatabaseError(error: unknown): unknown {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    seen.add(current);
    const code = 'code' in current ? current.code : undefined;
    if (code === '23P01') {
      return new PeriodError('period_overlap', 'Fiscal periods of a company cannot overlap.');
    }
    if (code === '23505') {
      return new PeriodError('fiscal_year_exists', 'That fiscal year already exists.');
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return error;
}
