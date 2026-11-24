import type { ResolvedScope, VerifiedAuthContext } from '@loomtiq/tenancy';

export interface ScopeOrgRows {
  readonly companies: readonly { readonly id: string }[];
  readonly branches: readonly { readonly id: string; readonly companyId: string }[];
  /**
   * For a unit assignment: the branches under the unit and active, each on its own business date
   * today, already worked out by the caller from the dated hierarchy. Ignored for every other level.
   */
  readonly unitBranchIds?: readonly string[];
  /**
   * For a unit assignment: the company at the top of the unit's path. A unit never changes company,
   * so a branch of any other company is dropped, even if the hierarchy still lists it under the unit.
   * Null or absent gives the unit nothing.
   */
  readonly unitCompanyId?: string | null;
}

/**
 * Map a verified assignment onto branch and company ids.
 * Rows are already limited to the caller's tenant. A branch's company is `companyId`
 * on that branch row. Ids are sorted so the session string is stable.
 */
export function scopeFromOrg(auth: VerifiedAuthContext, rows: ScopeOrgRows): ResolvedScope {
  const companyIds = uniqueSorted(rows.companies.map((company) => company.id));
  const assignment = auth.assignment;
  switch (assignment.level) {
    case 'branch': {
      const branch = rows.branches.find((item) => item.id === assignment.branchId);
      if (!branch || !companyIds.includes(branch.companyId)) {
        return { branchIds: [], companyIds: [] };
      }
      return { branchIds: [branch.id], companyIds: [branch.companyId] };
    }
    case 'company': {
      const companyId = assignment.companyId;
      if (!companyIds.includes(companyId)) {
        return { branchIds: [], companyIds: [] };
      }
      return {
        branchIds: uniqueSorted(
          rows.branches
            .filter((branch) => branch.companyId === companyId)
            .map((branch) => branch.id),
        ),
        companyIds: [companyId],
      };
    }
    case 'unit': {
      const unitCompanyId = rows.unitCompanyId;
      if (!unitCompanyId || !companyIds.includes(unitCompanyId)) {
        return { branchIds: [], companyIds: [] };
      }
      const underUnit = new Set(rows.unitBranchIds ?? []);
      const branches = rows.branches.filter(
        (branch) => underUnit.has(branch.id) && branch.companyId === unitCompanyId,
      );
      return {
        branchIds: uniqueSorted(branches.map((branch) => branch.id)),
        companyIds: uniqueSorted(branches.map((branch) => branch.companyId)),
      };
    }
    case 'corporate':
      return {
        branchIds: uniqueSorted(rows.branches.map((branch) => branch.id)),
        companyIds,
      };
    default: {
      const unknown: never = assignment;
      throw new Error(`Unknown scope assignment ${JSON.stringify(unknown)}.`);
    }
  }
}

function uniqueSorted(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort();
}
