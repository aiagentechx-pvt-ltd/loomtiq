import type { AppDatabase } from '@loomtiq/db';
import {
  requireScopedRow,
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { ianaTimeZoneSchema, type IanaTimeZone } from '@loomtiq/contracts';
import {
  findBranchSetting,
  findVisibleBranch,
  findVisibleCompany,
  listVisibleBranchTimeZones,
  type BranchRecord,
  type OwnedSettingRecord,
  type CompanyRecord,
} from '../infra/repository';

export interface OrgCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
}

export async function readCompany(caller: OrgCaller, id: string): Promise<CompanyRecord> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    requireScopedRow(await findVisibleCompany(tx, id)),
  );
}

export async function readBranch(caller: OrgCaller, id: string): Promise<BranchRecord> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    requireScopedRow(await findVisibleBranch(tx, id)),
  );
}

export async function readBranchSetting(
  caller: OrgCaller,
  id: string,
): Promise<OwnedSettingRecord> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    requireScopedRow(await findBranchSetting(tx, id)),
  );
}

/**
 * The distinct time zones of the active branches in the caller's scope, for a caller that works
 * out a business date. Branches with no zone are left out. This reads zones; it is not a work-date
 * resolver.
 */
export async function readBranchTimeZones(caller: OrgCaller): Promise<IanaTimeZone[]> {
  const zones = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    listVisibleBranchTimeZones(tx),
  );
  return [...new Set(zones)].map((zone) => ianaTimeZoneSchema.parse(zone));
}
