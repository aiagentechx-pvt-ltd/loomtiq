import { withScopedTransaction } from '@loomtiq/tenancy';
import { listVisibleActiveBranchOptions, listVisibleCompanyOptions } from '../infra/repository';
import type { OrgCaller } from './records';

export interface CompanyBranchOptions {
  companies: readonly { id: string; code: string; name: string }[];
  branches: readonly { id: string; code: string; name: string; companyId: string }[];
}

/** The active companies in the caller's scope and their active branches, for a form that offers both. */
export async function listCompaniesWithActiveBranches(
  caller: OrgCaller,
): Promise<CompanyBranchOptions> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const companies = await listVisibleCompanyOptions(tx);
    const branches = await listVisibleActiveBranchOptions(
      tx,
      companies.map((company) => company.id),
    );
    return { companies, branches };
  });
}
