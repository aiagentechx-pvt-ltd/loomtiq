import type { AppDatabase } from '@loomtiq/db';
import { ScopedRecordNotFoundError } from '@loomtiq/tenancy';
import { findBranch } from '../infra/repository';

/**
 * The company a branch belongs to, read on the caller's open transaction so
 * row-level security applies. Used by the host for quality's companyOfBranch
 * port (HOST-1 exception to the api-only rule).
 */
export async function companyIdOfBranch(tx: AppDatabase, branchId: string): Promise<string> {
  const row = await findBranch(tx, branchId);
  if (!row) {
    throw new ScopedRecordNotFoundError(`Branch ${branchId} was not found.`);
  }
  return row.companyId;
}
