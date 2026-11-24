import { withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { scopeFromOrg, type ScopeOrgRows } from '../domain/scope';
import { listScopeRows } from '../infra/repository';
import { listUnitsById } from '../infra/unit-repository';
import { plainDateIn } from './unit-sync';
import { branchesUnderAsOfTx, isActiveOn, rootCompanyOf, unitPathAsOfTx } from './unit-tree';

export interface OrgScopeResolverOptions {
  /** The clock a regional assignment reads "today" from. Tests move it across an effective date. */
  readonly now?: () => Date;
}

/**
 * Scope resolver for the tenancy port. It reads `org.branch.company_id` in its
 * own transaction before the caller sets `app.branch_ids` and `app.company_ids`.
 * The read uses only the verified tenant id.
 *
 * A unit assignment resolves to the branches that are under the unit, and active, each on that
 * branch's own business date today (ADR-0017 decision 3, root rule 4), so a branch sits in exactly
 * one region at any moment. Only branches of the unit's own company count. Nothing is cached: every
 * call reads the dated links, so a reorganisation reaches an RO user's branch set on the first
 * request on or after its effective date.
 */
export function orgScopeResolver(
  db: AppDatabase,
  options: OrgScopeResolverOptions = {},
): ScopeResolver {
  const now = options.now ?? (() => new Date());
  return {
    async resolve(auth) {
      const assignment = auth.assignment;
      const rows = await withTenantTransaction(
        db,
        {
          tenantId: auth.tenantId,
          userId: auth.userId,
          branchIds: [],
          companyIds: [],
        },
        async (tx): Promise<ScopeOrgRows> => {
          const scopeRows = await listScopeRows(tx);
          return assignment.level === 'unit'
            ? {
                ...scopeRows,
                ...(await unitRows(tx, assignment.unitId, scopeRows.branches, now())),
              }
            : scopeRows;
        },
      );
      return scopeFromOrg(auth, rows);
    },
  };
}

/**
 * The branches under the unit, each judged on its own business date at `at`. The tenant's branches
 * can be on up to three calendar dates at one instant, so the branch set is read once per date in
 * use (usually one), and a branch is kept only from the read for its own date.
 */
async function unitRows(
  tx: AppDatabase,
  unitId: string,
  branches: readonly { id: string; timeZone: string | null }[],
  at: Date,
): Promise<Pick<ScopeOrgRows, 'unitBranchIds' | 'unitCompanyId'>> {
  const dateOf = new Map(branches.map((branch) => [branch.id, plainDateIn(branch.timeZone, at)]));
  const dates = [...new Set(dateOf.values())].sort();
  const underUnit: string[] = [];
  let unitCompanyId: string | null = null;
  for (const date of dates) {
    const onDate = (await branchesUnderAsOfTx(tx, unitId, date)).filter(
      (id) => dateOf.get(id) === date,
    );
    if (onDate.length === 0) {
      continue;
    }
    // A unit never changes company, so its company on the first date with branches is its company.
    unitCompanyId ??= rootCompanyOf(await unitPathAsOfTx(tx, unitId, date));
    underUnit.push(...onDate);
  }
  const units = await listUnitsById(tx, underUnit);
  return {
    unitBranchIds: units
      .filter((item) => isActiveOn(item, dateOf.get(item.id) ?? ''))
      .map((item) => item.id),
    unitCompanyId,
  };
}
