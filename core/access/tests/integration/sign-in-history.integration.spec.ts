import { uuidv7 } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase } from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import { withAccessTransaction } from '../../infra/transaction';
import { findUser, insertUser, recordSignIn, saveLastBranch } from '../../infra/repository';

const database = useTestDatabase();

describe('sign-in history and the last branch used', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  function tenant() {
    const found = database.fixture.tenants[0];
    if (!found) {
      throw new Error('the fixture needs a tenant');
    }
    return found;
  }

  function inUserTx<T>(
    userId: string,
    run: Parameters<typeof withAccessTransaction<T>>[3],
  ): Promise<T> {
    return withAccessTransaction(
      database.app,
      { tenantId: tenant().id, userId },
      orgScopeResolver(database.app),
      run,
    );
  }

  it('keeps the sign-in being replaced as the previous one', async () => {
    const userId = uuidv7();
    await inUserTx(userId, (tx) =>
      insertUser(tx, { tenantId: tenant().id, userId, loginId: 'E-HIST' }),
    );
    const first = new Date('2026-11-01T08:00:00Z');
    const second = new Date('2026-11-10T09:30:00Z');

    await inUserTx(userId, (tx) => recordSignIn(tx, userId, first));
    const afterFirst = await inUserTx(userId, (tx) => findUser(tx, userId));
    expect(afterFirst?.lastSignInAt).toEqual(first);
    expect(afterFirst?.previousSignInAt).toBeNull();

    await inUserTx(userId, (tx) => recordSignIn(tx, userId, second));
    const afterSecond = await inUserTx(userId, (tx) => findUser(tx, userId));
    expect(afterSecond?.lastSignInAt).toEqual(second);
    expect(afterSecond?.previousSignInAt).toEqual(first);
  });

  it('records the last branch without bumping the version', async () => {
    const userId = uuidv7();
    const branch = tenant().branches[0];
    if (!branch) {
      throw new Error('the fixture needs a branch');
    }
    const created = await inUserTx(userId, (tx) =>
      insertUser(tx, { tenantId: tenant().id, userId, loginId: 'E-LAST' }),
    );

    await inUserTx(userId, (tx) =>
      saveLastBranch(tx, userId, { level: 'corporate', branchId: branch.id, companyId: null }),
    );

    const after = await inUserTx(userId, (tx) => findUser(tx, userId));
    expect(after?.focus).toEqual({ level: 'corporate', branchId: branch.id, companyId: null });
    expect(after?.version).toBe(created.version);
  });
});
