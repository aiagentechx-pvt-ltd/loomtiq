import type { VerifiedAuthContext } from './auth-context';

export interface ResolvedScope {
  branchIds: readonly string[];
  companyIds: readonly string[];
}

/**
 * Turns a verified assignment into the branch and company id sets for the session.
 * The org module implements this over `org.branch.company_id`. This package does not.
 *
 * The wrapper calls `resolve` before `SET LOCAL`. The implementation receives
 * the verified tenant id and must not read `app.*` session settings.
 *
 * Sets the implementation has to return:
 * - branch: `branchIds` is that branch, `companyIds` is its current company
 * - company: `branchIds` is every branch in the tenant with that `company_id`, `companyIds` is that company
 * - unit: `branchIds` is every active branch under that org unit today, `companyIds` is those branches' companies
 * - corporate: every branch and every company in the tenant
 *
 * A branch assignment therefore sees every company-owned row of its current company.
 * Limiting those rows to branches a warehouse serves is still open.
 */
export interface ScopeResolver {
  resolve(auth: VerifiedAuthContext): Promise<ResolvedScope>;
}
