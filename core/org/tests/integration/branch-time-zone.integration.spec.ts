import { PermissionCatalogue } from '@loomtiq/auth';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  applyOrgSeed,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { eq } from 'drizzle-orm';
import { branchTimeZone, setBranchTimeZone, type OrgWriteDeps } from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { findBranch } from '../../infra/repository';
import { branch as branchTable } from '../../infra/schema';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();

describe('branch IANA time zone', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('stores the zone through executeWrite and returns WRITE-003 with the latest branch', async () => {
    const tenant = home();
    const branch = tenant.branches[0];
    const head = tenant.users.corporate;
    if (!branch) {
      throw new Error('the fixture needs a branch');
    }
    expect(branchTimeZone({ timeZone: null })).toBeNull();

    const written = await setBranchTimeZone(deps(head), branch.id, {
      version: 1,
      timeZone: 'Asia/Calcutta',
      branchId: '018f0000-0000-7000-8000-000000000099',
    });
    expect(written.data).toMatchObject({
      id: branch.id,
      kind: 'branch',
      timeZone: 'Asia/Kolkata',
      version: 2,
    });

    const row = await findBranchInTenant(head, branch.id);
    expect(row?.timeZone).toBe('Asia/Kolkata');
    expect(branchTimeZone({ timeZone: row?.timeZone ?? null })).toBe('Asia/Kolkata');

    await expect(
      setBranchTimeZone(deps(head), branch.id, { version: 1, timeZone: 'Asia/Dhaka' }),
    ).rejects.toMatchObject({
      code: 'WRITE-003',
      status: 409,
      conflict: {
        version: 2,
        changedBy: { type: 'user', displayName: head.email },
        server: { id: branch.id, timeZone: 'Asia/Kolkata', version: 2 },
      },
    });
    const kept = await findBranchInTenant(head, branch.id);
    expect(kept?.timeZone).toBe('Asia/Kolkata');
    expect(kept?.version).toBe(2);

    const history = await withAuditedTransaction(
      database.app,
      authOf(head),
      orgScopeResolver(database.app),
      { type: 'user', id: head.id, label: head.email },
      (tx) =>
        listRecordHistory(tx, { module: 'org', entity: 'branch', entityId: branch.id, limit: 20 }, [
          branch.id,
        ]),
    );
    expect(
      history.items.some((item) => item.fieldName === 'time_zone' && item.after === 'Asia/Kolkata'),
    ).toBe(true);
    expect(
      history.items.some((item) => item.fieldName === 'write_outcome' && item.after === 'updated'),
    ).toBe(true);
    expect(
      history.items.some((item) => item.fieldName === 'write_outcome' && item.after === 'conflict'),
    ).toBe(true);
  });

  it('hides another branch and rejects an offset before it is stored', async () => {
    const tenant = home();
    const branch = tenant.branches[0];
    const other = tenant.users.branch[1];
    if (!branch || !other) {
      throw new Error('the fixture needs two branches');
    }
    await expect(
      setBranchTimeZone(deps(other), branch.id, { version: 1, timeZone: 'Asia/Dhaka' }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });

    try {
      await setBranchTimeZone(deps(tenant.users.corporate), branch.id, {
        version: 1,
        timeZone: '+06:00',
      });
      throw new Error('expected WRITE-001');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      expect(error).toMatchObject({ code: 'WRITE-001' });
      expect((error as WriteError).fields?.some((field) => field.field === 'timeZone')).toBe(true);
    }
    expect((await findBranchInTenant(tenant.users.corporate, branch.id))?.timeZone).toBeNull();
  });

  it('rejects fixed offsets and Etc/* in the database', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const branch = tenant.branches[0];
    if (!branch) {
      throw new Error('the fixture needs a branch');
    }
    expect((await findBranchInTenant(head, branch.id))?.timeZone).toBeNull();

    const resolver = orgScopeResolver(database.app);
    for (const zone of ['+06:00', 'Etc/GMT-6', 'UTC+5:30']) {
      await expect(
        withAuditedTransaction(
          database.app,
          authOf(head),
          resolver,
          { type: 'user', id: head.id, label: head.email },
          (tx) =>
            tx.update(branchTable).set({ timeZone: zone }).where(eq(branchTable.id, branch.id)),
        ),
      ).rejects.toSatisfy((error: unknown) =>
        /branch_time_zone_iana_chk|23514/.test(errorText(error)),
      );
    }
    expect((await findBranchInTenant(head, branch.id))?.timeZone).toBeNull();
  });
});

function errorText(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error) {
      parts.push(current.message);
      current = current.cause;
      continue;
    }
    const record = current as { message?: unknown; code?: unknown; cause?: unknown };
    if (typeof record.message === 'string') {
      parts.push(record.message);
    }
    if (typeof record.code === 'string') {
      parts.push(record.code);
    }
    current = record.cause;
  }
  return parts.join('\n');
}

function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function deps(user: SeededUser): OrgWriteDeps {
  return {
    db: database.app,
    catalogue,
    resolver: orgScopeResolver(database.app),
    auth: authOf(user),
    granted: new Set(),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

async function findBranchInTenant(user: SeededUser, id: string) {
  return withAuditedTransaction(
    database.app,
    authOf(user),
    orgScopeResolver(database.app),
    { type: 'user', id: user.id, label: user.email },
    (tx) => findBranch(tx, id),
  );
}
