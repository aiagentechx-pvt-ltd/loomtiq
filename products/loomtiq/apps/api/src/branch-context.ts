import { listPeriods, PeriodError, resolvePeriod } from '@loomtiq/periods';
import { withScopedTransaction } from '@loomtiq/tenancy';
import type {
  BranchContextReader,
  BranchNameListReader,
  BranchNameReader,
  BusinessToday,
} from '@loomtiq/access';
import type { WorkingContext } from '@loomtiq/contracts';
import {
  branchTimeZone,
  readBranch,
  readBranchNames,
  readCompany,
  unitPathAsOf,
} from '@loomtiq/org';
import { plainDateIn } from './business-date';

type FinancialYear = NonNullable<WorkingContext['financialYear']>;

/**
 * The names and the financial year `GET /auth/context` shows for a branch.
 *
 * The year is the one holding today's business date at the branch, from the company's calendar in
 * `@loomtiq/periods`. It is `closed` when every regular period of the year is closed, `open`
 * otherwise. A company with no year over that date gives `null`.
 */
export function orgBranchContext(businessToday: BusinessToday): BranchContextReader {
  return async (caller, branchId) => {
    const branch = await readBranch(caller, branchId);
    const [company, today] = await Promise.all([
      readCompany(caller, branch.companyId),
      businessToday(caller, branchId),
    ]);
    const division = await visibleDivision(caller, branchId, today);
    const financialYear = await withScopedTransaction(
      caller.db,
      caller.auth,
      caller.resolver,
      async (tx): Promise<FinancialYear | null> => {
        try {
          const period = await resolvePeriod(tx, company.id, today);
          const periods = await listPeriods(tx, period.fiscalYearId);
          const first = periods[0];
          const last = periods[periods.length - 1];
          if (!first || !last) {
            return null;
          }
          return {
            id: period.fiscalYearId,
            label: period.fiscalYearLabel,
            startsOn: first.startsOn,
            endsOn: last.endsOn,
            state: periods.every((item) => item.status === 'closed') ? 'closed' : 'open',
          };
        } catch (error) {
          if (error instanceof PeriodError && error.code === 'no_period') {
            return null;
          }
          throw error;
        }
      },
    );
    return {
      company: { id: company.id, code: company.code, name: company.name },
      division,
      branch: { id: branch.id, code: branch.code, name: branch.name },
      financialYear,
      businessDate: today,
    };
  };
}

/**
 * The code, name and division of a branch the caller's assignment reaches. The division is read as `GET /auth/context` reads it, on today's business date at the branch. Two reads per branch: the branch and its unit path. `branchLabel` reads one branch this way; `GET /auth/branches` reads many through `orgBranchNameList`.
 */
export function orgBranchName(now: () => Date = () => new Date()): BranchNameReader {
  return async (caller, branchId) => {
    const branch = await readBranch(caller, branchId);
    // Today at the branch, from the row already read, as `orgBusinessToday` works it out.
    const today = plainDateIn(branchTimeZone(branch), now());
    const division = await visibleDivision(caller, branchId, today);
    return {
      id: branch.id,
      code: branch.code,
      name: branch.name,
      active: branch.active,
      division: division ? { id: division.id, name: division.name } : null,
    };
  };
}

/**
 * The code, name and division of many branches the caller's assignment reaches, for
 * `GET /auth/branches`. Org reads them together, so the cost does not grow with the number of
 * branches; each answer is the one `orgBranchName` gives for that branch.
 */
export function orgBranchNameList(now: () => Date = () => new Date()): BranchNameListReader {
  return async (caller, branchIds) => {
    const records = await readBranchNames(caller, branchIds, now);
    return records.map((record) => ({
      id: record.id,
      code: record.code,
      name: record.name,
      active: record.active,
      division: record.division,
    }));
  };
}

/** The visible division above the branch on that date, or null when the tenant uses none. */
async function visibleDivision(
  caller: Parameters<BranchNameReader>[0],
  branchId: string,
  date: string,
): Promise<{ id: string; code: string; name: string } | null> {
  const path = await unitPathAsOf(caller, branchId, date);
  const division = path.find((node) => node.level === 'division' && !node.hidden);
  return division?.code && division.name
    ? { id: division.id, code: division.code, name: division.name }
    : null;
}
