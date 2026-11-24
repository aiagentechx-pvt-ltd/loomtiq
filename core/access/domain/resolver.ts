import type { ScopeResolver } from '@loomtiq/tenancy';

/**
 * Stand-in when a caller does not pass a resolver. The api passes
 * `orgScopeResolver` from `@loomtiq/org`, which reads `org.branch.company_id`.
 * A branch grant resolves to that branch and no company. A company grant returns
 * that company and no branches. A unit grant and corporate return empty sets.
 */
export const pendingOrgScopeResolver: ScopeResolver = {
  async resolve(auth) {
    switch (auth.assignment.level) {
      case 'branch':
        return { branchIds: [auth.assignment.branchId], companyIds: [] };
      case 'company':
        return { branchIds: [], companyIds: [auth.assignment.companyId] };
      case 'unit':
      case 'corporate':
        return { branchIds: [], companyIds: [] };
      default: {
        const unknown: never = auth.assignment;
        throw new Error(`Unknown scope assignment ${JSON.stringify(unknown)}.`);
      }
    }
  },
};
