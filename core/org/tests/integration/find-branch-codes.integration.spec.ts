import { withAuditedTransaction } from '@loomtiq/audit';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { findBranchCodes, orgScopeResolver } from '../../index';

const database = useTestDatabase();

describe('findBranchCodes', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it("#501 TC1 gives the code of each visible branch and leaves another tenant's out", async () => {
    const home = database.fixture.tenants[0];
    const away = database.fixture.tenants[1];
    if (!home || !away) {
      throw new Error('the fixture needs two tenants');
    }
    const ids = [...home.branches, ...away.branches].map((branch) => branch.id);

    expect(await codesSeenBy(home.users.corporate, ids)).toEqual(
      new Map(home.branches.map((branch) => [branch.id, branch.code])),
    );
  });

  it("#501 TC1 leaves out a branch outside the caller's own scope", async () => {
    const home = database.fixture.tenants[0];
    const branchUser = home?.users.branch[0];
    if (!home || branchUser?.assignment.level !== 'branch') {
      throw new Error('the fixture needs a user of one branch');
    }
    const { branchId } = branchUser.assignment;
    const ownBranch = home.branches.find((branch) => branch.id === branchId);
    const ids = home.branches.map((branch) => branch.id);

    expect(await codesSeenBy(branchUser, ids)).toEqual(new Map([[branchId, ownBranch?.code]]));
  });
});

/** The codes a signed-in user gets for these ids. */
function codesSeenBy(user: SeededUser, branchIds: readonly string[]) {
  return withAuditedTransaction(
    database.app,
    { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    orgScopeResolver(database.app),
    { type: 'user', id: user.id, label: user.email },
    (tx) => findBranchCodes(tx, branchIds),
  );
}
