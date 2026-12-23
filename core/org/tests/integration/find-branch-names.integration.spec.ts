import { withAuditedTransaction } from '@loomtiq/audit';
import type { AppDatabase } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import { findBranchNames, orgScopeResolver } from '../../index';

const database = useTestDatabase();

describe('findBranchNames', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it("#463 TC5 names the visible branches and leaves another tenant's out", async () => {
    const home = database.fixture.tenants[0];
    const away = database.fixture.tenants[1];
    if (!home || !away) {
      throw new Error('the fixture needs two tenants');
    }
    const ids = [...home.branches, ...away.branches].map((branch) => branch.id);

    const names = await withScoped(home.users.corporate, orgScopeResolver(database.app), (tx) =>
      findBranchNames(tx, ids),
    );

    expect(names).toEqual(new Map(home.branches.map((branch) => [branch.id, branch.name])));
  });

  it("#463 TC5 leaves out a branch outside the caller's own scope", async () => {
    const home = database.fixture.tenants[0];
    const branchUser = home?.users.branch[0];
    const ownBranch = home?.branches.find(
      (branch) => branch.id === branchUser?.assignment.branchId,
    );
    if (!home || !branchUser || !ownBranch) {
      throw new Error('the fixture needs a user of one branch');
    }

    const names = await withScoped(branchUser, orgScopeResolver(database.app), (tx) =>
      findBranchNames(
        tx,
        home.branches.map((branch) => branch.id),
      ),
    );

    expect(names).toEqual(new Map([[ownBranch.id, ownBranch.name]]));
  });
});

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function withScoped<T>(
  user: SeededUser,
  resolver: ScopeResolver,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withAuditedTransaction(
    database.app,
    authOf(user),
    resolver,
    { type: 'user', id: user.id, label: user.email },
    run,
  );
}
