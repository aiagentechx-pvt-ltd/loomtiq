import { findUserNames, usersHoldingPermissionAtBranch } from '@loomtiq/access';
import type { AppDatabase } from '@loomtiq/db';
import { companyIdOfBranch } from '@loomtiq/org';
import { orgTreeReads, unitIdsAboveBranch } from '../push/floor-push';

const ASSIGN_KEY = 'quality.request.edit';

async function holdersAtBranch(tx: AppDatabase, branchId: string): Promise<string[]> {
  const companyId = await companyIdOfBranch(tx, branchId);
  const unitIds = await unitIdsAboveBranch({ branchId, at: new Date() }, orgTreeReads(tx));
  return usersHoldingPermissionAtBranch(tx, ASSIGN_KEY, { branchId, companyId, unitIds });
}

/** The people who hold the assign permission at this branch, by name. */
export async function listPeopleWhoCanAssign(
  tx: AppDatabase,
  branchId: string,
): Promise<readonly { id: string; name: string }[]> {
  const holders = await holdersAtBranch(tx, branchId);
  const names = await findUserNames(tx, holders);
  return holders.flatMap((id) => {
    const name = names.get(id);
    return name === undefined ? [] : [{ id, name }];
  });
}

/** Names of the people who hold the assign permission at this branch. Anyone else is left out. */
export async function lookupPeopleWhoCanAssign(
  tx: AppDatabase,
  branchId: string,
  personIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (personIds.length === 0) {
    return new Map();
  }
  const holders = new Set(await holdersAtBranch(tx, branchId));
  return findUserNames(
    tx,
    personIds.filter((personId) => holders.has(personId)),
  );
}
