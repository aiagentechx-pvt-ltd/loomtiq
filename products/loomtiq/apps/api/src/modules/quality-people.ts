import { findUserNames, usersHoldingPermissionAtBranch } from '@loomtiq/access';
import type { AppDatabase } from '@loomtiq/db';
import { companyIdOfBranch } from '@loomtiq/org';
import { orgTreeReads, unitIdsAboveBranch } from '../push/floor-push';

const ASSIGN_KEY = 'quality.request.edit';

/** Names of the people who hold the assign permission at this branch. Anyone else is left out. */
export async function lookupPeopleWhoCanAssign(
  tx: AppDatabase,
  branchId: string,
  personIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (personIds.length === 0) {
    return new Map();
  }
  const companyId = await companyIdOfBranch(tx, branchId);
  const unitIds = await unitIdsAboveBranch({ branchId, at: new Date() }, orgTreeReads(tx));
  const holders = new Set(
    await usersHoldingPermissionAtBranch(tx, ASSIGN_KEY, { branchId, companyId, unitIds }),
  );
  return findUserNames(
    tx,
    personIds.filter((personId) => holders.has(personId)),
  );
}
