import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';

/** What a business-date reader needs: the module's database and resolver, and the signed-in user. */
export interface BusinessDateCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
}

/**
 * Today's business date, `YYYY-MM-DD`, for the signed-in user (rule 4). With an active branch it
 * is that branch's date; without one, the earliest date across the tenant's branches, or UTC when
 * no branch has a time zone. The api host supplies it from the org module.
 */
export type BusinessToday = (
  caller: BusinessDateCaller,
  activeBranchId: string | null,
) => Promise<string>;
