import { withAuditedTransaction } from '@loomtiq/audit';
import type { AppDatabase } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { findBranchCodes, findBranchNames, orgScopeResolver } from '../../index';

const database = useTestDatabase();

describe('findBranchNames and findBranchCodes', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it("#463 TC5 #501 TC1 gives the names and codes of the visible branches and leaves another tenant's out", async () => {
    const home = database.fixture.tenants[0];
    const away = database.fixture.tenants[1];
    if (!home || !away) {
      throw new Error('the fixture needs two tenants');
    }
    const ids = [...home.branches, ...away.branches].map((branch) => branch.id);

    expect(await namesSeenBy(home.users.corporate, ids)).toEqual(
      new Map(home.branches.map((branch) => [branch.id, branch.name])),
    );
    expect(await codesSeenBy(home.users.corporate, ids)).toEqual(
      new Map(home.branches.map((branch) => [branch.id, branch.code])),
    );
  });

  it("#463 TC5 #501 TC1 leaves out a branch outside the caller's own scope", async () => {
    const home = database.fixture.tenants[0];
    const branchUser = home?.users.branch[0];
    if (!home || branchUser?.assignment.level !== 'branch') {
      throw new Error('the fixture needs a user of one branch');
    }
    const { branchId } = branchUser.assignment;
    const ownBranch = home.branches.find((branch) => branch.id === branchId);
    const ids = home.branches.map((branch) => branch.id);

    expect(await namesSeenBy(branchUser, ids)).toEqual(new Map([[branchId, ownBranch?.name]]));
    expect(await codesSeenBy(branchUser, ids)).toEqual(new Map([[branchId, ownBranch?.code]]));
  });
});

const namesSeenBy = (user: SeededUser, branchIds: readonly string[]) =>
  readAs(user, (tx) => findBranchNames(tx, branchIds));

const codesSeenBy = (user: SeededUser, branchIds: readonly string[]) =>
  readAs(user, (tx) => findBranchCodes(tx, branchIds));

/** Reads on a transaction of a signed-in user. */
function readAs<Found>(user: SeededUser, read: (tx: AppDatabase) => Promise<Found>) {
  return withAuditedTransaction(
    database.app,
    { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    orgScopeResolver(database.app),
    { type: 'user', id: user.id, label: user.email },
    read,
  );
}
