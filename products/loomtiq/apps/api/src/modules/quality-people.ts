import { findUserNames, usersHoldingPermissionAtBranch } from '@loomtiq/access';
import type { AppDatabase } from '@loomtiq/db';
import { companyIdOfBranch } from '@loomtiq/org';
import type { QualityPorts } from '@loomtiq/quality';
import { orgTreeReads, unitIdsAboveBranch } from '../push/floor-push';

const TAKE_KEY = 'quality.inspection.save';

async function holdersAtBranch(tx: AppDatabase, branchId: string): Promise<string[]> {
  const companyId = await companyIdOfBranch(tx, branchId);
  const unitIds = await unitIdsAboveBranch({ branchId, at: new Date() }, orgTreeReads(tx));
  return usersHoldingPermissionAtBranch(tx, TAKE_KEY, { branchId, companyId, unitIds });
}

/** The people who may take a request at this branch, with their names. */
async function listPeopleWhoCanTake(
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

/** Names of the people who may take a request at this branch. Anyone else is left out. */
async function lookupPeopleWhoCanAssign(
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

/** Who a request can be given to, and the names of the people requests were given to. */
export const qualityPeoplePorts = {
  lookupPeople: lookupPeopleWhoCanAssign,
  listAssignees: listPeopleWhoCanTake,
  namePeople: findUserNames,
} satisfies Pick<QualityPorts, 'lookupPeople' | 'listAssignees' | 'namePeople'>;
