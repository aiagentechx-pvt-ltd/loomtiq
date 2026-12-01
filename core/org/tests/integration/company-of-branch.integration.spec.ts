import { withAuditedTransaction } from '@loomtiq/audit';
import type { AppDatabase } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { ScopedRecordNotFoundError, type ScopeResolver, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { companyIdOfBranch, orgScopeResolver } from '../../index';

const database = useTestDatabase();

describe('companyIdOfBranch', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('returns the company of a visible branch and hides another tenant', async () => {
    const home = database.fixture.tenants[0];
    const away = database.fixture.tenants[1];
    if (!home || !away) {
      throw new Error('the fixture needs two tenants');
    }
    const branch = home.branches[0];
    const awayBranch = away.branches[0];
    if (!branch || !awayBranch) {
      throw new Error('each fixture tenant needs a branch');
    }
    const head = home.users.corporate;
    const resolver = orgScopeResolver(database.app);

    const companyId = await withScoped(head, resolver, (tx) => companyIdOfBranch(tx, branch.id));
    expect(companyId).toBe(branch.companyId);

    await expect(
      withScoped(head, resolver, (tx) => companyIdOfBranch(tx, awayBranch.id)),
    ).rejects.toBeInstanceOf(ScopedRecordNotFoundError);
    await expect(
      withScoped(head, resolver, (tx) => companyIdOfBranch(tx, awayBranch.id)),
    ).rejects.toMatchObject({ code: 'not_found' });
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
