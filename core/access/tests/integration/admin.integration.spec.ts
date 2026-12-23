import { and, eq } from 'drizzle-orm';
import { createLocalJWKSet } from 'jose';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { createAccessTokenVerifier, PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { createDatabase, createPool, uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import {
  createRole,
  createUser,
  deactivateRole,
  deactivateUser,
  getRole,
  listPermissionCatalogue,
  listRoleHolders,
  listRoleDirectory,
  listUserDirectory,
  reactivateRole,
  reactivateUser,
  resetUserPassword,
  updateRole,
  updateUser,
  type AdminDeps,
  type AdminPrincipal,
} from '../../application/admin';
import {
  IdentityDirectoryError,
  type CreateLoginInput,
  type IdentityDirectory,
  type IssueTemporaryPasswordInput,
  type PolicyLevelData,
} from '../../application/identity';
import {
  AccessService,
  readCookie,
  SESSION_COOKIE,
  type AccessRuntime,
} from '../../application/session';
import type { UnitDirectory } from '../../application/units';
import { permissions, usersEdit, usersSave } from '../../domain/permissions';
import {
  appUser,
  browserSession,
  passwordIssue,
  role,
  rolePermission,
  scopeAssignment,
} from '../../infra/schema';
import {
  countActiveGrantHolders,
  findUser,
  insertUser,
  replaceAssignments,
  saveActive,
  type AssignmentDraft,
} from '../../infra/repository';
import { readReceiptResult } from './floor-test-support';
import { grantsForceRowSecurity, plantGrants, rerunMigration } from './migration.sql-escape';
import { PRODUCT_KEY } from '../product-key';

const database = useTestDatabase();
const saveUsers = permissionKey(usersSave);
const editUsers = permissionKey(usersEdit);
/** What the tenant must always keep one active user able to do. */
const manageUsers = [saveUsers, editUsers];

describe('user and role administration', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const granted = new Set(permissions.map((item) => permissionKey(item)));
  /** Admin needs no org rows: a branch resolves to itself, and every other level, unit included, to nothing. */
  const resolver: ScopeResolver = {
    async resolve(auth) {
      switch (auth.assignment.level) {
        case 'branch':
          return { branchIds: [auth.assignment.branchId], companyIds: [] };
        case 'unit':
        case 'company':
        case 'corporate':
          return { branchIds: [], companyIds: [] };
        default: {
          const unknown: never = auth.assignment;
          throw new Error(`Unknown scope assignment ${JSON.stringify(unknown)}.`);
        }
      }
    },
  };

  beforeEach(async () => {
    await database.reset();
  });

  it('creates a user, ignores client scope, and audits the issue but never the password', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, ['access.roles.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const created = await createUser(deps, principal(tenantId, actorId), {
      employeeCode: ' EMP-ADA ',
      email: ' Ada@Example.com ',
      displayName: 'Ada',
      identityCheck: identityCheck(),
      tenantId: uuidv7(),
      branchId: uuidv7(),
      userId: uuidv7(),
      assignments: [{ level: 'corporate', roleId }],
    });
    const data = created.data as {
      id: string;
      employeeCode: string;
      email: string | null;
      displayName: string;
      version: number;
      assignments: { roleId: string; level: string; branchId: string | null }[];
    };
    expect(data.employeeCode).toBe('EMP-ADA');
    expect(data.email).toBe('ada@example.com');
    expect(data.displayName).toBe('Ada');
    expect(data.version).toBe(1);
    expect(data.assignments).toEqual([
      expect.objectContaining({ roleId, level: 'corporate', branchId: null }),
    ]);
    // The password comes back once, beside the data, and is not in the data.
    expect(created.issued.temporaryPassword).toMatch(/^TEMP-/);
    expect(JSON.stringify(created.data)).not.toContain(created.issued.temporaryPassword);
    const stored = await scoped(tenantId, actorId, (tx) =>
      tx.select().from(appUser).where(eq(appUser.id, data.id)),
    );
    expect(stored[0]?.tenantId).toBe(tenantId);
    expect(stored[0]?.employeeCode).toBe('EMP-ADA');
    expect(identity.users.get(data.id)).toMatchObject({
      loginId: 'EMP-ADA',
      organizationId: tenantId,
      identityCheck: { checkedBy: 'Desk Dev', method: 'id-card-seen' },
    });
    const history = await historyFor(tenantId, actorId, 'app_user', data.id);
    expect(JSON.stringify(history.items)).not.toContain(created.issued.temporaryPassword);
    expect(
      history.items.some((item) => item.fieldName === 'employee_code' && item.after === 'EMP-ADA'),
    ).toBe(true);
    expect(
      history.items.some((item) => item.fieldName === 'display_name' && item.after === 'Ada'),
    ).toBe(true);

    // The issue is its own audited row: who issued it, for whom, the check, and when.
    const issues = await scoped(tenantId, actorId, (tx) =>
      tx.select().from(passwordIssue).where(eq(passwordIssue.userId, data.id)),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      reason: 'first',
      checkedBy: 'Desk Dev',
      checkMethod: 'id-card-seen',
      createdBy: actorId,
    });
    const issueHistory = await historyFor(tenantId, actorId, 'password_issue', issues[0]?.id ?? '');
    expect(JSON.stringify(issueHistory.items)).not.toContain(created.issued.temporaryPassword);
    expect(issueHistory.items.map((item) => item.fieldName).sort()).toEqual([
      'check_method',
      'checked_at',
      'checked_by',
      'reason',
      'user_id',
      'write_outcome',
    ]);
    expect(issueHistory.items.every((item) => item.actorLabel === `${actorId}@example.com`)).toBe(
      true,
    );
  });

  it('refuses a user without an identity check, and calls IAM for nothing', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, manageUsers);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    const { identityCheck: _omitted, ...withoutCheck } = userBody('EMP-1', roleId);
    await expect(createUser(deps, actor, withoutCheck)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'identityCheck' })],
    });
    for (const broken of [
      { ...identityCheck(), checkedBy: '   ' },
      { ...identityCheck(), method: 'telepathy' },
      { ...identityCheck(), checkedAt: new Date(Date.now() + 86_400_000).toISOString() },
    ]) {
      await expect(
        createUser(deps, actor, { ...userBody('EMP-1', roleId), identityCheck: broken }),
      ).rejects.toMatchObject({ code: 'WRITE-001' });
    }
    expect(identity.users.size).toBe(0);
  });

  it('rejects a duplicate employee code before IAM can reset a live login, and a stale version', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, manageUsers);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    const created = await createUser(deps, actor, userBody('EMP-1', roleId));
    const data = created.data as { id: string; version: number };
    const before = structuredClone(identity.users.get(data.id));
    await expect(createUser(deps, actor, userBody('emp-1', roleId))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'employeeCode' })],
    });
    expect(identity.users.size).toBe(1);
    expect(identity.issued).toBe(1);
    expect(identity.users.get(data.id)).toEqual(before);
    const updated = await updateUser(deps, actor, data.id, {
      ...userBody('EMP-1', roleId),
      version: data.version,
      displayName: 'Demo Admin',
    });
    expect((updated.data as { version: number }).version).toBe(2);
    await expect(
      updateUser(deps, actor, data.id, {
        ...userBody('EMP-1', roleId),
        version: 1,
        displayName: 'Stale',
      }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    expect(identity.users.get(data.id)).toMatchObject({ loginId: 'EMP-1', name: 'Demo Admin' });
    const rows = await scoped(tenantId, actorId, (tx) =>
      tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.employeeCode, 'EMP-1')),
    );
    expect(rows.map((row) => row.id)).toEqual([data.id]);
  });

  it('PERF-F13 TC1 the saved user equals the listed user', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const roleId = await seedRole(tenantId, actorId, manageUsers);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(new FakeDirectory());
    const actor = principal(tenantId, actorId);
    const created = await createUser(deps, actor, userBody('EMP-1', roleId));
    const account = created['data'] as { id: string; version: number };
    const updated = await updateUser(deps, actor, account.id, {
      ...userBody('EMP-1', roleId),
      version: account.version,
      email: 'saved.user@example.com',
    });
    const listed = await listUserDirectory(deps, actor, { search: 'EMP-1', page: 1, pageSize: 25 });
    expect(listed['data'].rows).toHaveLength(1);
    expect(updated['data']).toEqual(listed['data'].rows[0]);
  });

  it('removes the new login when the user row cannot be saved', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, manageUsers);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    await createUser(deps, actor, userBody('EMP-1', roleId, 'shared@example.com'));
    await expect(
      createUser(deps, actor, userBody('EMP-2', roleId, 'shared@example.com')),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'email' })],
    });
    expect(identity.discarded).toHaveLength(1);
    expect([...identity.users.values()].map((user) => user.loginId)).toEqual(['EMP-1']);
    const rows = await scoped(tenantId, actorId, (tx) =>
      tx.select({ code: appUser.employeeCode }).from(appUser),
    );
    expect(rows.map((row) => row.code)).not.toContain('EMP-2');
    // The code can be used again, because the failed attempt left nothing behind.
    await createUser(deps, actor, userBody('EMP-2', roleId, 'other@example.com'));
    expect(identity.users.size).toBe(2);
  });

  it('reports and surfaces a new login that could not be removed', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    identity.discardLogin = () => Promise.reject(new Error('iam is down'));
    const roleId = await seedRole(tenantId, actorId, manageUsers);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const reported: string[] = [];
    const deps = adminDeps(identity, (message) => reported.push(message));
    const actor = principal(tenantId, actorId);
    await createUser(deps, actor, userBody('EMP-1', roleId, 'shared@example.com'));
    await expect(
      createUser(deps, actor, userBody('EMP-2', roleId, 'shared@example.com')),
    ).rejects.toThrow(/could not be removed/);
    const orphan = [...identity.users.entries()].find(([, user]) => user.loginId === 'EMP-2');
    expect(orphan).toBeDefined();
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain(orphan?.[0]);
    expect(reported[0]).toContain('EMP-2');
    expect(reported[0]).toContain('iam is down');
  });

  it('resets a password with an identity check, audits it, and shows it once', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, manageUsers);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    const created = await createUser(deps, actor, userBody('EMP-1', roleId));
    const userId = (created.data as { id: string }).id;

    await expect(
      resetUserPassword(deps, actor, userId, { commandId: uuidv7() }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'identityCheck' })],
    });
    expect(identity.issued).toBe(1);

    const reset = await resetUserPassword(deps, actor, userId, {
      commandId: uuidv7(),
      identityCheck: { ...identityCheck(), method: 'video-call' },
    });
    expect(identity.issued).toBe(2);
    const resetPassword = reset.issued?.temporaryPassword;
    expect(resetPassword).toMatch(/^TEMP-/);
    expect(resetPassword).not.toBe(created.issued.temporaryPassword);
    expect(JSON.stringify(reset.data)).not.toContain(resetPassword);
    const issues = await scoped(tenantId, actorId, (tx) =>
      tx.select().from(passwordIssue).where(eq(passwordIssue.userId, userId)),
    );
    expect(issues.map((row) => row.reason).sort()).toEqual(['first', 'reset']);
    const resetRow = issues.find((row) => row.reason === 'reset');
    expect(resetRow).toMatchObject({ checkMethod: 'video-call', createdBy: actorId });
    const history = await historyFor(tenantId, actorId, 'password_issue', resetRow?.id ?? '');
    expect(JSON.stringify(history.items)).not.toContain(resetPassword);
    expect(
      history.items.some(
        (item) => item.fieldName === 'check_method' && item.after === 'video-call',
      ),
    ).toBe(true);

    await expect(
      resetUserPassword(deps, actor, uuidv7(), {
        commandId: uuidv7(),
        identityCheck: identityCheck(),
      }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    const loaded = await listUserDirectory(deps, actor, { search: 'EMP-1', page: 1, pageSize: 25 });
    const version = loaded.data.rows[0]?.version;
    await deactivateUser(deps, actor, userId, { version });
    await expect(
      resetUserPassword(deps, actor, userId, {
        commandId: uuidv7(),
        identityCheck: identityCheck(),
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'user' })],
    });
    expect(identity.issued).toBe(2);
  });

  /** A user with a first password, and an administrator who may reset it. */
  async function userToReset() {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, manageUsers);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    const created = await createUser(deps, actor, userBody('EMP-1', roleId));
    const userId = (created.data as { id: string }).id;
    const resets = () =>
      scoped(tenantId, actorId, (tx) =>
        tx
          .select()
          .from(passwordIssue)
          .where(and(eq(passwordIssue.userId, userId), eq(passwordIssue.reason, 'reset'))),
      );
    return { identity, deps, actor, tenantId, actorId, userId, resets };
  }

  it('#1064 TC2 the same command sent twice resets the password once and shows it once', async () => {
    const { identity, deps, actor, tenantId, userId, resets } = await userToReset();
    const body = { commandId: uuidv7(), identityCheck: identityCheck() };

    const first = await resetUserPassword(deps, actor, userId, body);
    const working = identity.users.get(userId)?.password;
    const repeat = await resetUserPassword(deps, actor, userId, body);

    expect(first.issued?.temporaryPassword).toBe(working);
    expect(repeat).toEqual({ ['data']: first.data, issued: null });
    expect(identity.users.get(userId)?.password).toBe(working);
    expect(await resets()).toHaveLength(1);
    const receipt = await readReceiptResult(database.app, resolver, {
      tenantId,
      commandId: body.commandId,
    });
    expect(receipt).toMatchObject({ userId });
    expect(JSON.stringify(receipt)).not.toContain(working);
  });

  it('#1064 TC2 the same command sent twice at once leaves the one password that was shown', async () => {
    const { identity, deps, actor, userId, resets } = await userToReset();
    const body = { commandId: uuidv7(), identityCheck: identityCheck() };

    const answers = await Promise.all([
      resetUserPassword(deps, actor, userId, body),
      resetUserPassword(deps, actor, userId, body),
    ]);

    const shown = answers.flatMap((answer) => answer.issued?.temporaryPassword ?? []);
    expect(shown).toEqual([identity.users.get(userId)?.password]);
    expect(await resets()).toHaveLength(1);
  });

  it('#1064 TC3 refuses a used command id with another check or for another person', async () => {
    const { identity, deps, actor, actorId, userId, resets } = await userToReset();
    const body = { commandId: uuidv7(), identityCheck: identityCheck() };
    await resetUserPassword(deps, actor, userId, body);
    const working = identity.users.get(userId)?.password;

    await expect(
      resetUserPassword(deps, actor, userId, {
        ...body,
        identityCheck: { ...body.identityCheck, method: 'video-call' },
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    await expect(resetUserPassword(deps, actor, actorId, body)).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    expect(identity.users.get(userId)?.password).toBe(working);
    expect(await resets()).toHaveLength(1);
  });

  it('#1064 a reset IAM refused is audited, and its command does not run again', async () => {
    const { identity, deps, actor, userId, resets } = await userToReset();
    const body = { commandId: uuidv7(), identityCheck: identityCheck() };
    const login = identity.users.get(userId);
    if (!login) {
      throw new Error(`IAM holds no login for user ${userId}.`);
    }
    identity.users.delete(userId);
    await expect(resetUserPassword(deps, actor, userId, body)).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    identity.users.set(userId, login);

    expect((await resetUserPassword(deps, actor, userId, body)).issued).toBeNull();
    expect(await resets()).toHaveLength(1);
  });

  it('refuses every admin write from a branch user who can manage users', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const branchId = uuidv7();
    const identity = new FakeDirectory();
    const headRole = await seedRole(tenantId, actorId, manageUsers, 'corporate');
    const branchRole = await seedRole(tenantId, actorId, manageUsers, 'branch-clerk');
    await seedUser(tenantId, actorId, `${actorId}@example.com`, branchRole, {
      level: 'branch',
      branchId,
    });
    const deps = adminDeps(identity);
    const actor = branchPrincipal(tenantId, actorId, branchId);
    const missing = { code: 'AUTH-005' };
    await expect(
      createUser(deps, actor, userBody('ada@example.com', headRole)),
    ).rejects.toMatchObject(missing);
    await expect(
      updateUser(deps, actor, actorId, { ...userBody('ada@example.com', headRole), version: 1 }),
    ).rejects.toMatchObject(missing);
    await expect(
      resetUserPassword(deps, actor, actorId, {
        commandId: uuidv7(),
        identityCheck: identityCheck(),
      }),
    ).rejects.toMatchObject(missing);
    await expect(deactivateUser(deps, actor, actorId, { version: 1 })).rejects.toMatchObject(
      missing,
    );
    await expect(reactivateUser(deps, actor, actorId, { version: 1 })).rejects.toMatchObject(
      missing,
    );
    await expect(
      createRole(deps, actor, { code: 'branch-clerk', name: 'Branch clerk', permissionKeys: [] }),
    ).rejects.toMatchObject(missing);
    await expect(
      updateRole(deps, actor, headRole, {
        name: 'Changed',
        version: 1,
        permissionKeys: manageUsers,
      }),
    ).rejects.toMatchObject(missing);
    await expect(deactivateRole(deps, actor, headRole, { version: 1 })).rejects.toMatchObject(
      missing,
    );
    await expect(reactivateRole(deps, actor, headRole, { version: 1 })).rejects.toMatchObject(
      missing,
    );
    expect(identity.users.size).toBe(0);
  });

  it('lists every registered permission key', () => {
    const wide = new PermissionCatalogue();
    wide.register([
      ...permissions,
      { module: 'master-data', menu: 'company', action: 'view', label: 'View companies' },
      { module: 'master-data', menu: 'organisation', action: 'view', label: 'View organisation' },
    ]);
    const listed = listPermissionCatalogue(
      { ...adminDeps(new FakeDirectory()), catalogue: wide },
      principal(uuidv7(), uuidv7()),
    );
    expect(listed.data.map((item) => item.key).sort()).toEqual([
      'access.badges.edit',
      'access.badges.save',
      'access.badges.view',
      'access.devices.edit',
      'access.devices.save',
      'access.devices.view',
      'access.notices.edit',
      'access.notices.save',
      'access.notices.view',
      'access.pins.save',
      'access.plan.view',
      'access.policy.edit',
      'access.policy.view',
      'access.roles.edit',
      'access.roles.save',
      'access.roles.view',
      'access.supplier-users.save',
      'access.users.edit',
      'access.users.save',
      'access.users.view',
      'audit.security-events.view',
      'master-data.company.view',
      'master-data.organisation.view',
    ]);
  });

  it('never lists or grants an internal key', async () => {
    const internalKey = {
      module: 'workforce',
      menu: 'employee-sync',
      action: 'save',
      label: 'Apply employee events',
      internal: true,
    } as const;
    const withInternal = new PermissionCatalogue();
    withInternal.register([...permissions, internalKey]);
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const roleId = await seedRole(tenantId, actorId, [
      ...manageUsers,
      'access.roles.view',
      'access.roles.save',
    ]);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = { ...adminDeps(new FakeDirectory()), catalogue: withInternal };
    const actor = principal(tenantId, actorId);

    const listed = listPermissionCatalogue(deps, actor);
    expect(listed.data.map((item) => item.key)).not.toContain('workforce.employee-sync.save');

    await expect(
      createRole(deps, actor, {
        code: 'sync',
        name: 'Sync',
        permissionKeys: ['access.users.view', 'workforce.employee-sync.save'],
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'permissionKeys' })],
    });
    const roles = await scoped(tenantId, actorId, (tx) =>
      tx.select({ code: role.code }).from(role),
    );
    expect(roles.map((row) => row.code)).not.toContain('sync');
  });

  it('rejects deactivating yourself and the last user manager', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const otherId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, [...manageUsers, 'access.users.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    await seedUser(tenantId, otherId, `${otherId}@example.com`, roleId);
    const deps = adminDeps(identity);
    await expect(
      deactivateUser(deps, principal(tenantId, actorId), actorId, { version: 1 }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'active', message: 'You cannot deactivate your own user.' }],
    });
    expect(identity.revoked).toEqual([]);

    const removed = await deactivateUser(deps, principal(tenantId, actorId), otherId, {
      version: 1,
    });
    expect((removed.data as { active: boolean }).active).toBe(false);
    expect(identity.revoked).toEqual([otherId]);

    const outsider = uuidv7();
    await expect(
      deactivateUser(deps, principal(tenantId, outsider), actorId, { version: 1 }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        {
          field: 'active',
          message: 'The tenant must keep an active user who can keep managing users.',
        },
      ],
    });
    const stillActive = await scoped(tenantId, actorId, (tx) =>
      tx.select({ active: appUser.active }).from(appUser).where(eq(appUser.id, actorId)),
    );
    expect(stillActive[0]?.active).toBe(true);
    expect(identity.revoked).toEqual([otherId]);
  });

  it('runs the deactivation hook inside an administrator deactivation, and rolls back with it', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const otherId = uuidv7();
    const thirdId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, [...manageUsers, 'access.users.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    await seedUser(tenantId, otherId, `${otherId}@example.com`, roleId);
    await seedUser(tenantId, thirdId, `${thirdId}@example.com`, roleId);
    const seen: { userId: string; active: boolean | undefined }[] = [];
    const deps: AdminDeps = {
      ...adminDeps(identity),
      onUserDeactivated: async (tx, userId) => {
        const rows = await tx
          .select({ active: appUser.active })
          .from(appUser)
          .where(eq(appUser.id, userId));
        seen.push({ userId, active: rows[0]?.active });
      },
    };

    await deactivateUser(deps, principal(tenantId, actorId), otherId, { version: 1 });
    expect(seen).toEqual([{ userId: otherId, active: false }]);
    expect(identity.revoked).toEqual([otherId]);

    const failing: AdminDeps = {
      ...adminDeps(identity),
      onUserDeactivated: () => Promise.reject(new Error('seat release failed')),
    };
    await expect(
      deactivateUser(failing, principal(tenantId, actorId), thirdId, { version: 1 }),
    ).rejects.toThrow('seat release failed');
    const third = await scoped(tenantId, actorId, (tx) =>
      tx.select({ active: appUser.active }).from(appUser).where(eq(appUser.id, thirdId)),
    );
    expect(third[0]?.active).toBe(true);
    expect(identity.revoked).toEqual([otherId]);
  });

  it('lets only one of two managers deactivate the other', async () => {
    const tenantId = uuidv7();
    const firstId = uuidv7();
    const secondId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, firstId, manageUsers);
    await seedUser(tenantId, firstId, `${firstId}@example.com`, roleId);
    await seedUser(tenantId, secondId, `${secondId}@example.com`, roleId);
    const pool = createPool(database.appUrl, 1);
    const other = createDatabase(pool);
    try {
      const results = await overlapManagerGuards(() => [
        deactivateUser(adminDeps(identity), principal(tenantId, firstId), secondId, { version: 1 }),
        deactivateUser(
          { ...adminDeps(identity), db: other },
          principal(tenantId, secondId),
          firstId,
          { version: 1 },
        ),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((result) => result.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({
        code: 'WRITE-001',
        fields: [
          {
            field: 'active',
            message: 'The tenant must keep an active user who can keep managing users.',
          },
        ],
      });
      const holders = await scoped(tenantId, firstId, (tx) =>
        countActiveGrantHolders(tx, manageUsers),
      );
      expect(holders).toBe(1);
      const rows = await scoped(tenantId, firstId, (tx) =>
        tx.select({ active: appUser.active }).from(appUser),
      );
      expect(rows.filter((row) => row.active)).toHaveLength(1);
    } finally {
      await pool.end();
    }
  });

  it('lets only one of two role edits remove a user manager', async () => {
    const tenantId = uuidv7();
    const firstId = uuidv7();
    const secondId = uuidv7();
    const identity = new FakeDirectory();
    const firstRole = await seedRole(tenantId, firstId, manageUsers, 'manager-a');
    const secondRole = await seedRole(tenantId, firstId, manageUsers, 'manager-b');
    await seedUser(tenantId, firstId, `${firstId}@example.com`, firstRole);
    await seedUser(tenantId, secondId, `${secondId}@example.com`, secondRole);
    const actor = principal(tenantId, firstId);
    const pool = createPool(database.appUrl, 1);
    const other = createDatabase(pool);
    try {
      const results = await overlapManagerGuards(() => [
        updateRole(adminDeps(identity), actor, firstRole, {
          name: 'Manager A',
          version: 1,
          permissionKeys: ['access.roles.view'],
        }),
        updateRole({ ...adminDeps(identity), db: other }, actor, secondRole, {
          name: 'Manager B',
          version: 1,
          permissionKeys: ['access.roles.view'],
        }),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((result) => result.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({
        code: 'WRITE-001',
        fields: [
          {
            field: 'permissionKeys',
            message: 'The tenant must keep an active user who can keep managing users.',
          },
        ],
      });
      const holders = await scoped(tenantId, firstId, (tx) =>
        countActiveGrantHolders(tx, manageUsers),
      );
      expect(holders).toBe(1);
      const grants = await scoped(tenantId, firstId, (tx) =>
        tx
          .select({ roleId: rolePermission.roleId })
          .from(rolePermission)
          .where(eq(rolePermission.permissionKey, editUsers)),
      );
      expect(grants).toHaveLength(1);
    } finally {
      await pool.end();
    }
  });

  it('rejects a role or assignment change that removes the last user manager', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, [...manageUsers, 'access.roles.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    const loaded = await getRole(deps, actor, roleId);
    const version = (loaded.data as { version: number }).version;

    await expect(
      updateRole(deps, actor, roleId, {
        name: 'Owner',
        version,
        permissionKeys: ['access.roles.view'],
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'permissionKeys' })],
    });
    const keys = await scoped(tenantId, actorId, (tx) =>
      tx.select({ key: rolePermission.permissionKey }).from(rolePermission),
    );
    expect(keys.map((row) => row.key)).toEqual(expect.arrayContaining(manageUsers));

    await expect(deactivateRole(deps, actor, roleId, { version })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'active' })],
    });
    const roleRow = await scoped(tenantId, actorId, (tx) =>
      tx.select({ active: role.active }).from(role).where(eq(role.id, roleId)),
    );
    expect(roleRow[0]?.active).toBe(true);

    const viewer = await createRole(deps, actor, {
      code: 'viewer',
      name: 'Viewer',
      permissionKeys: ['access.users.view'],
    });
    const viewerId = (viewer.data as { id: string }).id;
    await expect(
      updateUser(deps, actor, actorId, {
        email: `${actorId}@example.com`,
        displayName: `${actorId}@example.com`,
        version: 1,
        assignments: [{ level: 'corporate', roleId: viewerId }],
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'assignments' })],
    });
    const assignments = await scoped(tenantId, actorId, (tx) =>
      tx.select({ roleId: scopeAssignment.roleId }).from(scopeAssignment),
    );
    expect(assignments.map((row) => row.roleId)).toEqual([roleId]);
  });

  it('allows a permission edit that restores user management', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, ['access.roles.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    const loaded = await getRole(deps, actor, roleId);
    const saved = await updateRole(deps, actor, roleId, {
      name: 'Owner',
      version: (loaded.data as { version: number }).version,
      permissionKeys: [...manageUsers, 'not.a.real.key', ...manageUsers],
    });
    expect((saved.data as { permissionKeys: string[] }).permissionKeys).toEqual(
      [...manageUsers].sort(),
    );
    const holders = await scoped(tenantId, actorId, (tx) =>
      tx.select({ key: rolePermission.permissionKey }).from(rolePermission),
    );
    expect(holders.map((row) => row.key).sort()).toEqual([...manageUsers].sort());
  });

  it('deletes an unticked key, keeps the role code, and searches by that code', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, [...manageUsers, 'access.roles.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);
    const before = await scoped(tenantId, actorId, (tx) =>
      tx
        .select({ id: rolePermission.id, key: rolePermission.permissionKey })
        .from(rolePermission)
        .where(eq(rolePermission.permissionKey, 'access.roles.view')),
    );
    const grantId = before[0]?.id;
    if (!grantId) {
      throw new Error('The view grant was not inserted.');
    }
    const loaded = await getRole(deps, actor, roleId);
    const code = (loaded.data as { code: string }).code;
    const saved = await updateRole(deps, actor, roleId, {
      name: 'Renamed',
      version: (loaded.data as { version: number }).version,
      code: 'changed-code',
      permissionKeys: manageUsers,
    });
    expect((saved.data as { code: string; name: string }).code).toBe(code);
    expect((saved.data as { name: string }).name).toBe('Renamed');
    const grantHistory = await historyFor(tenantId, actorId, 'role_permission', grantId);
    expect(
      grantHistory.items.some(
        (item) => item.action === 'delete' && item.fieldName === 'permission_key',
      ),
    ).toBe(true);
    const found = await listUserDirectory(deps, actor, { search: code, page: 1, pageSize: 25 });
    expect(found.data.total).toBe(1);
    expect(found.data.activeCount).toBeGreaterThanOrEqual(1);
    expect(found.data.inactiveCount).toBeGreaterThanOrEqual(0);
    expect(found.data.rows[0]?.id).toBe(actorId);
    const roles = await listRoleDirectory(deps, actor, { search: 'renamed' });
    expect(roles.data.rows.map((row) => row.id)).toEqual([roleId]);
  });

  it('returns AUTH-010 for an inactive user and lets a reactivated user sign in', async () => {
    const tenantId = uuidv7();
    const userId = uuidv7();
    const loginId = `E-${userId}`;
    const sessions = await accessService();
    const token = await database.issuer.issueAccessToken({ id: userId, tenantId, loginId });
    const signedIn = await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } });
    expect(signedIn.loginId).toBe(loginId);

    await scoped(tenantId, userId, async (tx) => {
      await tx.update(appUser).set({ active: false }).where(eq(appUser.id, userId));
    });
    // The stored employee code is the record. A different claim does not rename the user.
    const changedLogin = await database.issuer.issueAccessToken({
      id: userId,
      tenantId,
      loginId: 'CHANGED-1',
    });
    await expect(
      sessions.authenticate({ headers: { authorization: `Bearer ${changedLogin}` } }),
    ).rejects.toMatchObject({ code: 'AUTH-010', status: 403 });
    const unchanged = await scoped(tenantId, userId, (tx) =>
      tx
        .select({ code: appUser.employeeCode, email: appUser.email })
        .from(appUser)
        .where(eq(appUser.id, userId)),
    );
    expect(unchanged[0]).toEqual({ code: loginId, email: null });

    await expect(sessions.switchBranch(signedIn, uuidv7())).rejects.toMatchObject({
      code: 'AUTH-010',
    });

    const roleId = await seedRole(tenantId, userId, manageUsers);
    await scoped(tenantId, userId, (tx) =>
      tx.insert(scopeAssignment).values({
        tenantId,
        userId,
        roleId,
        level: 'corporate',
        branchId: null,
        companyId: null,
        createdBy: userId,
        updatedBy: userId,
      }),
    );
    const version = await scoped(tenantId, userId, (tx) =>
      tx.select({ version: appUser.version }).from(appUser).where(eq(appUser.id, userId)),
    );
    const directory = new FakeDirectory();
    await reactivateUser(adminDeps(directory), principal(tenantId, userId), userId, {
      version: version[0]?.version,
    });
    // An employee exit disables the IAM login, so reactivation enables it again.
    expect(directory.enabled).toEqual([userId]);
    const restored = await sessions.authenticate({ headers: { authorization: `Bearer ${token}` } });
    expect(restored.userId).toBe(userId);
    expect(manageUsers.every((key) => restored.permissions.has(key))).toBe(true);
  });

  it('uses AUTH-010 when the browser session is gone and the user is inactive', async () => {
    const tenantId = uuidv7();
    const userId = uuidv7();
    const sessions = await accessServiceFor(tenantId, userId);
    const started = await sessions.beginSignIn();
    const authorize = new URL(started.url);
    const completed = await sessions.completeSignIn({
      oidcCookie: readCookie(started.cookie, 'loomtiq_oidc'),
      code: 'ok',
      state: authorize.searchParams.get('state') ?? undefined,
      error: undefined,
    });
    const cookie = completed.cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
    await scoped(tenantId, userId, (tx) =>
      tx.delete(browserSession).where(eq(browserSession.userId, userId)),
    );
    await expect(sessions.authenticate({ headers: { cookie } })).rejects.toMatchObject({
      code: 'AUTH-007',
      status: 401,
    });
    await scoped(tenantId, userId, (tx) =>
      tx.update(appUser).set({ active: false }).where(eq(appUser.id, userId)),
    );
    await expect(sessions.authenticate({ headers: { cookie } })).rejects.toMatchObject({
      code: 'AUTH-010',
      status: 403,
    });
  });

  it('does not grant permissions from an inactive role', async () => {
    const tenantId = uuidv7();
    const managerId = uuidv7();
    const viewerId = uuidv7();
    const identity = new FakeDirectory();
    const managerRole = await seedRole(tenantId, managerId, [
      ...manageUsers,
      'access.roles.save',
      'access.roles.edit',
    ]);
    const viewerRole = await seedRole(tenantId, managerId, ['access.users.view'], 'viewer');
    await seedUser(tenantId, managerId, `${managerId}@example.com`, managerRole);
    await seedUser(tenantId, viewerId, `${viewerId}@example.com`, viewerRole);
    const deps = adminDeps(identity);
    const loaded = await getRole(deps, principal(tenantId, managerId), viewerRole);
    await deactivateRole(deps, principal(tenantId, managerId), viewerRole, {
      version: (loaded.data as { version: number }).version,
    });
    const sessions = await accessService();
    const token = await database.issuer.issueAccessToken({
      id: viewerId,
      tenantId,
      loginId: `${viewerId}@example.com`,
    });
    const principalView = await sessions.authenticate({
      headers: { authorization: `Bearer ${token}` },
    });
    expect(principalView.permissions.has('access.users.view')).toBe(false);
  });

  it('remaps old grants: manage becomes save and edit, move becomes edit, and a rerun changes nothing', async () => {
    const tenantId = uuidv7();
    const otherTenantId = uuidv7();
    const actorId = uuidv7();
    const manager = await seedRole(tenantId, actorId, ['access.roles.view'], 'manager');
    const branchAdmin = await seedRole(tenantId, actorId, [], 'branch-admin');
    const migrated = await seedRole(tenantId, actorId, [], 'already-migrated');
    const elsewhere = await seedRole(otherTenantId, actorId, [], 'elsewhere');
    const plant = (roleId: string, tenant: string, key: string) => ({
      tenantId: tenant,
      roleId,
      actorId,
      key,
    });
    await plantGrants(database.adminUrl, [
      plant(manager, tenantId, 'access.users.manage'),
      plant(manager, tenantId, 'access.manager'),
      plant(branchAdmin, tenantId, 'master-data.branch.manage'),
      plant(branchAdmin, tenantId, 'master-data.branch.move'),
      plant(migrated, tenantId, 'master-data.branch.edit'),
      plant(migrated, tenantId, 'master-data.branch.manage'),
      plant(elsewhere, otherTenantId, 'master-data.company.move'),
    ]);
    const keysOf = async (tenant: string, roleId: string) =>
      (
        await scoped(tenant, actorId, (tx) =>
          tx
            .select({ key: rolePermission.permissionKey })
            .from(rolePermission)
            .where(eq(rolePermission.roleId, roleId)),
        )
      )
        .map((row) => row.key)
        .sort();

    for (let run = 0; run < 2; run += 1) {
      await rerunMigration(database.adminUrl, '0002_permission_actions');
      expect(await keysOf(tenantId, manager)).toEqual([
        'access.manager',
        'access.roles.view',
        'access.users.edit',
        'access.users.save',
      ]);
      expect(await keysOf(tenantId, branchAdmin)).toEqual([
        'master-data.branch.edit',
        'master-data.branch.save',
      ]);
      expect(await keysOf(tenantId, migrated)).toEqual([
        'master-data.branch.edit',
        'master-data.branch.save',
      ]);
      expect(await keysOf(otherTenantId, elsewhere)).toEqual(['master-data.company.edit']);
      expect(await grantsForceRowSecurity(database.adminUrl)).toBe(true);
    }
    await expect(
      plantGrants(database.adminUrl, [plant(manager, tenantId, 'access.users.edit')]),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('counts the active people on a role, and lists the first few by name', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const roleId = await seedRole(tenantId, actorId, [...manageUsers, 'access.roles.view']);
    const otherRole = await seedRole(tenantId, actorId, ['access.users.view'], 'viewer');
    const ids = Array.from({ length: 7 }, () => uuidv7());
    for (const [index, id] of ids.entries()) {
      await seedUser(tenantId, id, `person-${index}@example.com`, roleId);
    }
    await scoped(tenantId, actorId, async (tx) => {
      await tx
        .update(appUser)
        .set({ active: false })
        .where(eq(appUser.id, ids[6] ?? ''));
    });
    await seedUser(tenantId, uuidv7(), 'viewer@example.com', otherRole);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, otherRole);
    const deps = adminDeps(identity);
    const actor = principal(tenantId, actorId);

    const people = await listRoleHolders(deps, actor, roleId);
    expect(people.data.total).toBe(6);
    expect(people.data.people.map((row) => row.displayName)).toEqual([
      'person-0@example.com',
      'person-1@example.com',
      'person-2@example.com',
      'person-3@example.com',
      'person-4@example.com',
    ]);
    expect(people.data.people[0]).toEqual({
      id: ids[0],
      displayName: 'person-0@example.com',
      employeeCode: 'person-0@example.com',
    });
    const single = await getRole(deps, actor, roleId);
    expect((single.data as { userCount: number }).userCount).toBe(6);
    const listed = await listRoleDirectory(deps, actor, { page: 1, pageSize: 25 });
    expect(Object.fromEntries(listed.data.rows.map((row) => [row.id, row.userCount]))).toEqual({
      [roleId]: 6,
      [otherRole]: 2,
    });
    await expect(listRoleHolders(deps, actor, uuidv7())).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(
      listRoleHolders(deps, { ...actor, permissions: new Set() }, roleId),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    // Names and employee codes need the users screen too, not only the roles screen.
    await expect(
      listRoleHolders(deps, { ...actor, permissions: new Set(['access.roles.view']) }, roleId),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      listRoleHolders(deps, { ...actor, permissions: new Set(['access.users.view']) }, roleId),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });

  it('refuses an assignment level it does not know instead of keying it as corporate', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const unknown = {
      level: 'territory',
      roleId: uuidv7(),
      branchId: null,
      companyId: null,
      unitId: null,
    } as unknown as AssignmentDraft;
    await expect(
      scoped(tenantId, actorId, (tx) =>
        replaceAssignments(tx, actorId, [unknown], {
          tenantId,
          actorId,
          at: new Date(),
          version: 1,
        }),
      ),
    ).rejects.toThrow('Unknown assignment level');
  });

  it('audits a role change with the rights before and after', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const roleId = await seedRole(tenantId, actorId, [...manageUsers, 'access.roles.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, roleId);
    const deps = adminDeps(new FakeDirectory());
    const actor = principal(tenantId, actorId);
    const loaded = await getRole(deps, actor, roleId);
    await updateRole(deps, actor, roleId, {
      name: 'Owner',
      version: (loaded.data as { version: number }).version,
      permissionKeys: [...manageUsers, 'access.roles.edit'],
    });
    const history = await historyFor(tenantId, actorId, 'role', roleId);
    const rights = history.items.find((item) => item.fieldName === 'permission_keys');
    expect(rights?.before).toEqual(['access.roles.view', ...manageUsers].sort());
    expect(rights?.after).toEqual([...manageUsers, 'access.roles.edit'].sort());
    expect(history.items.some((item) => item.fieldName === 'name')).toBe(false);
  });

  it('keeps one active user who can both create and change users', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const deps = adminDeps(new FakeDirectory());
    const actor = principal(tenantId, actorId);
    const ownerRole = await seedRole(tenantId, actorId, [...manageUsers, 'access.roles.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, ownerRole);
    const loaded = await getRole(deps, actor, ownerRole);
    const version = (loaded.data as { version: number }).version;
    for (const kept of [[saveUsers], [editUsers], []]) {
      await expect(
        updateRole(deps, actor, ownerRole, {
          name: 'Owner',
          version,
          permissionKeys: ['access.roles.view', ...kept],
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [
          { field: 'permissionKeys', message: expect.stringContaining('keep managing users') },
        ],
      });
    }

    const second = uuidv7();
    const saveOnly = await seedRole(tenantId, actorId, [saveUsers], 'save-only');
    const editOnly = await seedRole(tenantId, actorId, [editUsers], 'edit-only');
    await seedUser(tenantId, second, `${second}@example.com`, saveOnly);
    await scoped(tenantId, second, async (tx) => {
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId: second,
        roleId: editOnly,
        level: 'branch',
        branchId: uuidv7(),
        companyId: null,
        createdBy: second,
        updatedBy: second,
      });
    });
    // Save through one role and edit through another is not a manager: a session carries one role.
    await expect(
      updateRole(deps, actor, ownerRole, { name: 'Owner', version, permissionKeys: [] }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });

    const third = uuidv7();
    const both = await seedRole(tenantId, actorId, [saveUsers, editUsers], 'both');
    await seedUser(tenantId, third, `${third}@example.com`, both);
    await expect(
      updateRole(deps, actor, ownerRole, { name: 'Owner', version, permissionKeys: [] }),
    ).resolves.toBeDefined();
    const holders = await scoped(tenantId, actorId, (tx) =>
      countActiveGrantHolders(tx, [saveUsers, editUsers]),
    );
    expect(holders).toBe(1);
  });

  it('does not count a branch-level holder as the user manager the tenant must keep', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const deps = adminDeps(new FakeDirectory());
    const actor = principal(tenantId, actorId);
    const ownerRole = await seedRole(tenantId, actorId, [...manageUsers, 'access.roles.view']);
    await seedUser(tenantId, actorId, `${actorId}@example.com`, ownerRole);
    const branchRole = await seedRole(tenantId, actorId, manageUsers, 'branch-managers');
    const branchUser = uuidv7();
    await seedUser(tenantId, branchUser, `${branchUser}@example.com`, branchRole, {
      level: 'branch',
      branchId: uuidv7(),
    });
    const loaded = await getRole(deps, actor, ownerRole);
    await expect(
      updateRole(deps, actor, ownerRole, {
        name: 'Owner',
        version: (loaded.data as { version: number }).version,
        permissionKeys: ['access.roles.view', editUsers],
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'permissionKeys', message: expect.stringContaining('keep managing users') },
      ],
    });
    const holders = await scoped(tenantId, actorId, (tx) =>
      countActiveGrantHolders(tx, [saveUsers, editUsers]),
    );
    expect(holders).toBe(1);
  });

  it('gives a user a regional assignment, audits the unit, and refuses a unit it cannot assign', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const headRole = await seedRole(tenantId, actorId, [...manageUsers]);
    await seedUser(tenantId, actorId, 'EMP-HEAD', headRole);
    const regionalRole = await seedRole(tenantId, actorId, ['access.roles.view'], 'regional');
    const region = uuidv7();
    const hiddenOrCompany = uuidv7();
    const asked: string[][] = [];
    const units: UnitDirectory = {
      assignable: (_tx, ids) => {
        asked.push([...ids]);
        return Promise.resolve(new Set(ids.filter((id) => id === region)));
      },
      describe: (_tx, ids) =>
        Promise.resolve(
          new Map(
            ids
              .filter((id) => id === region)
              .map((id) => [id, { level: 'region' as const, code: 'R-NORTH', name: 'North' }]),
          ),
        ),
    };
    const deps = { ...adminDeps(identity), units };
    const actor = principal(tenantId, actorId);
    const regional = (unitId: string) => ({
      ...userBody('EMP-RO', regionalRole),
      assignments: [{ level: 'unit', roleId: regionalRole, unitId }],
    });

    await expect(createUser(deps, actor, regional(hiddenOrCompany))).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    expect(identity.users.size).toBe(0);
    await expect(createUser(adminDeps(identity), actor, regional(region))).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    expect(identity.users.size).toBe(0);

    const created = await createUser(deps, actor, regional(region));
    const data = created.data as {
      id: string;
      version: number;
      assignments: { level: string; unitId: string | null; branchId: string | null }[];
    };
    expect(data.assignments).toEqual([
      expect.objectContaining({
        level: 'unit',
        unitId: region,
        branchId: null,
        unitLevel: 'region',
        unitCode: 'R-NORTH',
        unitName: 'North',
      }),
    ]);
    expect(asked).toContainEqual([region]);
    const stored = await scoped(tenantId, actorId, (tx) =>
      tx.select().from(scopeAssignment).where(eq(scopeAssignment.userId, data.id)),
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      level: 'unit',
      unitId: region,
      branchId: null,
      companyId: null,
    });
    const history = await historyFor(tenantId, actorId, 'scope_assignment', stored[0]?.id ?? '');
    expect(
      history.items.some((item) => item.fieldName === 'unit_id' && item.after === region),
    ).toBe(true);

    // The same unit twice, and a unit beside a branch, never reach the database.
    await expect(
      updateUser(deps, actor, data.id, {
        ...regional(region),
        version: data.version,
        assignments: [
          { level: 'unit', roleId: regionalRole, unitId: region },
          { level: 'unit', roleId: regionalRole, unitId: region },
        ],
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
    // Replacing it with a unit the directory refuses leaves the stored row alone.
    await expect(
      updateUser(deps, actor, data.id, { ...regional(hiddenOrCompany), version: data.version }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
    const after = await scoped(tenantId, actorId, (tx) =>
      tx.select().from(scopeAssignment).where(eq(scopeAssignment.userId, data.id)),
    );
    expect(after.map((row) => row.unitId)).toEqual([region]);
  });

  it('edits a user whose region was made inactive later, but refuses to reactivate them on it', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const identity = new FakeDirectory();
    const headRole = await seedRole(tenantId, actorId, [...manageUsers]);
    await seedUser(tenantId, actorId, 'EMP-HEAD', headRole);
    const regionalRole = await seedRole(tenantId, actorId, ['access.roles.view'], 'regional');
    const region = uuidv7();
    const otherRegion = uuidv7();
    const assignable = new Set([region, otherRegion]);
    const units: UnitDirectory = {
      assignable: (_tx, ids) => Promise.resolve(new Set(ids.filter((id) => assignable.has(id)))),
      describe: () => Promise.resolve(new Map()),
    };
    const deps = { ...adminDeps(identity), units };
    const actor = principal(tenantId, actorId);
    const body = (...unitIds: string[]) => ({
      ...userBody('EMP-RO', regionalRole),
      assignments: unitIds.map((unitId) => ({ level: 'unit', roleId: regionalRole, unitId })),
    });
    const created = (await createUser(deps, actor, body(region))).data as { id: string };
    const versionOf = async () =>
      (await scoped(tenantId, actorId, (tx) => findUser(tx, created.id)))?.version ?? 0;

    // The region is made inactive after the assignment was given.
    assignable.delete(region);
    const edited = await updateUser(deps, actor, created.id, {
      ...body(region),
      displayName: 'Renamed',
      version: await versionOf(),
    });
    expect((edited.data as { displayName: string }).displayName).toBe('Renamed');
    // Adding another unit beside it checks only the new one.
    await updateUser(deps, actor, created.id, {
      ...body(region, otherRegion),
      version: await versionOf(),
    });
    await expect(
      updateUser(deps, actor, created.id, {
        ...body(region, otherRegion, uuidv7()),
        version: await versionOf(),
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });

    await deactivateUser(deps, actor, created.id, { version: await versionOf() });
    await expect(
      reactivateUser(deps, actor, created.id, { version: await versionOf() }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
    expect((await scoped(tenantId, actorId, (tx) => findUser(tx, created.id)))?.active).toBe(false);
    // Once the inactive region is taken off, the user comes back.
    await updateUser(deps, actor, created.id, { ...body(otherRegion), version: await versionOf() });
    await reactivateUser(deps, actor, created.id, { version: await versionOf() });
    expect((await scoped(tenantId, actorId, (tx) => findUser(tx, created.id)))?.active).toBe(true);
  });

  it('keeps a regional focus in the user row, and refuses a unit level without its unit', async () => {
    const tenantId = uuidv7();
    const actorId = uuidv7();
    const roleId = await seedRole(tenantId, actorId, ['access.roles.view']);
    const unitId = uuidv7();
    await scoped(tenantId, actorId, async (tx) => {
      await insertUser(tx, { tenantId, userId: actorId, loginId: 'EMP-RO', displayName: 'RO' });
      const user = await findUser(tx, actorId);
      if (!user) {
        throw new Error('the user was not saved');
      }
      await saveActive(tx, user, { level: 'unit', branchId: null, companyId: null });
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId: actorId,
        roleId,
        level: 'unit',
        unitId,
        createdBy: actorId,
        updatedBy: actorId,
      });
    });
    const [row] = await scoped(tenantId, actorId, (tx) =>
      tx.select().from(appUser).where(eq(appUser.id, actorId)),
    );
    expect(row).toMatchObject({ activeLevel: 'unit', activeBranchId: null, activeCompanyId: null });
    await expect(
      scoped(tenantId, actorId, (tx) =>
        tx.insert(scopeAssignment).values({
          tenantId,
          userId: actorId,
          roleId,
          level: 'unit',
          createdBy: actorId,
          updatedBy: actorId,
        }),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(tenantId, actorId, (tx) =>
        tx.insert(scopeAssignment).values({
          tenantId,
          userId: actorId,
          roleId,
          level: 'unit',
          unitId: uuidv7(),
          branchId: uuidv7(),
          createdBy: actorId,
          updatedBy: actorId,
        }),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(tenantId, actorId, (tx) =>
        tx.insert(scopeAssignment).values({
          tenantId,
          userId: actorId,
          roleId,
          level: 'unit',
          unitId,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      ),
    ).rejects.toThrow();
  });

  function adminDeps(identity: IdentityDirectory, report?: (message: string) => void): AdminDeps {
    return {
      db: database.app,
      catalogue,
      resolver,
      identity,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
      ...(report ? { report } : {}),
    };
  }

  function principal(tenantId: string, userId: string): AdminPrincipal {
    return {
      loginId: `${userId}@example.com`,
      permissions: granted,
      auth: { tenantId, userId, assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
    };
  }

  function branchPrincipal(tenantId: string, userId: string, branchId: string): AdminPrincipal {
    return {
      loginId: `${userId}@example.com`,
      permissions: granted,
      auth: { tenantId, userId, assignment: { level: 'branch', branchId } },
      scope: { branchIds: [branchId], companyIds: [] },
    };
  }

  function scoped<T>(
    tenantId: string,
    userId: string,
    run: (tx: AppDatabase) => Promise<T>,
  ): Promise<T> {
    return withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  async function seedRole(
    tenantId: string,
    actorId: string,
    keys: readonly string[],
    code = 'owner',
  ): Promise<string> {
    const roleId = uuidv7();
    await scoped(tenantId, actorId, async (tx) => {
      await tx.insert(role).values({
        id: roleId,
        tenantId,
        code: manageUsers.every((key) => keys.includes(key))
          ? code
          : `${code}-${roleId.slice(0, 8)}`,
        name: 'Owner',
        createdBy: actorId,
        updatedBy: actorId,
      });
      for (const key of keys) {
        await tx.insert(rolePermission).values({
          tenantId,
          roleId,
          permissionKey: key,
          createdBy: actorId,
          updatedBy: actorId,
        });
      }
    });
    return roleId;
  }

  async function seedUser(
    tenantId: string,
    userId: string,
    loginId: string,
    roleId: string,
    assignment: { level: 'corporate' } | { level: 'branch'; branchId: string } = {
      level: 'corporate',
    },
  ): Promise<void> {
    await scoped(tenantId, userId, async (tx) => {
      await insertUser(tx, { tenantId, userId, loginId, displayName: loginId });
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId,
        roleId,
        level: assignment.level,
        branchId: assignment.level === 'branch' ? assignment.branchId : null,
        companyId: null,
        createdBy: userId,
        updatedBy: userId,
      });
    });
  }

  function historyFor(tenantId: string, userId: string, entity: string, entityId: string) {
    return withAuditedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: userId, label: `${userId}@example.com` },
      (tx) => listRecordHistory(tx, { module: 'access', entity, entityId, limit: 50 }, []),
    );
  }

  async function accessService(): Promise<AccessService> {
    const verifier = createAccessTokenVerifier({
      issuer: database.issuer.issuer,
      accessAudience: database.issuer.audience,
      idTokenAudience: 'loomtiq-web',
      jwks: createLocalJWKSet(database.issuer.jwks()),
    });
    const runtime: AccessRuntime = {
      databaseUrl: database.appUrl,
      issuer: database.issuer.issuer,
      audience: database.issuer.audience,
      clientId: 'loomtiq-web',
      redirectUri: 'http://127.0.0.1:4200/auth/callback',
      postLogoutRedirectUri: 'http://127.0.0.1:4200/',
      webOrigin: 'http://127.0.0.1:4200',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
      secureCookies: false,
      bootstrapOwner: false,
    };
    return new AccessService({
      db: database.app,
      runtime,
      catalogue,
      resolver,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
      identity: new FakeDirectory(),
      verifier,
      oidc: {
        authorizationUrl: () => Promise.resolve('http://127.0.0.1/authorize'),
        exchangeCode: () => Promise.reject(new Error('This test signs bearer tokens.')),
        refresh: () => Promise.reject(new Error('This test signs bearer tokens.')),
        endSessionUrl: () => Promise.resolve('http://127.0.0.1/end'),
      },
    });
  }

  async function accessServiceFor(tenantId: string, userId: string): Promise<AccessService> {
    const loginId = `E-${userId}`;
    let nonce = '';
    const verifier = createAccessTokenVerifier({
      issuer: database.issuer.issuer,
      accessAudience: database.issuer.audience,
      idTokenAudience: 'loomtiq-web',
      jwks: createLocalJWKSet(database.issuer.jwks()),
    });
    const runtime: AccessRuntime = {
      databaseUrl: database.appUrl,
      issuer: database.issuer.issuer,
      audience: database.issuer.audience,
      clientId: 'loomtiq-web',
      redirectUri: 'http://127.0.0.1:4200/auth/callback',
      postLogoutRedirectUri: 'http://127.0.0.1:4200/',
      webOrigin: 'http://127.0.0.1:4200',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
      secureCookies: false,
      bootstrapOwner: false,
    };
    return new AccessService({
      db: database.app,
      runtime,
      catalogue,
      resolver,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
      identity: new FakeDirectory(),
      verifier,
      oidc: {
        async authorizationUrl(input) {
          nonce = input.nonce;
          const url = new URL('http://127.0.0.1/authorize');
          url.searchParams.set('state', input.state);
          return url.toString();
        },
        async exchangeCode() {
          return {
            accessToken: await database.issuer.issueAccessToken({ id: userId, tenantId, loginId }),
            refreshToken: 'refresh-token-plaintext-value-164',
            idToken: await database.issuer.issueIdToken({
              subject: userId,
              nonce,
              audience: 'loomtiq-web',
            }),
            expiresIn: 600,
          };
        },
        refresh: () => Promise.reject(new Error('This test does not refresh.')),
        endSessionUrl: () => Promise.resolve('http://127.0.0.1/end'),
      },
    });
  }
});

function overlapManagerGuards(
  start: () => [Promise<unknown>, Promise<unknown>],
): Promise<PromiseSettledResult<unknown>[]> {
  return Promise.allSettled(start());
}

function identityCheck() {
  return {
    checkedBy: 'Desk Dev',
    method: 'id-card-seen',
    checkedAt: new Date(Date.now() - 60_000).toISOString(),
  };
}

function userBody(employeeCode: string, roleId: string, email?: string) {
  return {
    employeeCode,
    ...(email ? { email } : {}),
    displayName: 'Ada',
    identityCheck: identityCheck(),
    assignments: [{ level: 'corporate' as const, roleId }],
  };
}

class FakeDirectory implements IdentityDirectory {
  readonly users = new Map<
    string,
    {
      loginId: string;
      name: string;
      organizationId: string;
      password: string;
      identityCheck: { checkedBy: string; method: string };
    }
  >();
  readonly revoked: string[] = [];
  readonly discarded: string[] = [];
  readonly disabled = new Set<string>();
  readonly enabled: string[] = [];
  /** How many temporary passwords were issued, the first ones and the resets. */
  issued = 0;

  async createLogin(
    input: CreateLoginInput,
  ): Promise<{ userId: string; temporaryPassword: string; expiresAt: Date }> {
    const taken = [...this.users.values()].some(
      (user) =>
        user.organizationId === input.organizationId &&
        user.loginId.toLowerCase() === input.loginId.toLowerCase(),
    );
    if (taken) {
      throw new IdentityDirectoryError('employeeCode', 'This login ID is already in use.');
    }
    const userId = uuidv7();
    const issue = this.issue();
    this.users.set(userId, {
      loginId: input.loginId,
      name: input.name,
      organizationId: input.organizationId,
      password: issue.temporaryPassword,
      identityCheck: {
        checkedBy: input.identityCheck.checkedBy,
        method: input.identityCheck.method,
      },
    });
    return { userId, ...issue };
  }

  async issueTemporaryPassword(
    input: IssueTemporaryPasswordInput,
  ): Promise<{ temporaryPassword: string; expiresAt: Date }> {
    const user = this.users.get(input.userId);
    if (!user) {
      throw new IdentityDirectoryError('user', 'The sign-in account was not found.');
    }
    const issue = this.issue();
    user.password = issue.temporaryPassword;
    return issue;
  }

  async updateLogin(input: { userId: string; name: string }): Promise<void> {
    const current = this.users.get(input.userId);
    if (current) {
      current.name = input.name;
    }
  }

  async discardLogin(userId: string): Promise<void> {
    this.discarded.push(userId);
    this.users.delete(userId);
  }

  async revokeSessions(userId: string): Promise<void> {
    this.revoked.push(userId);
  }

  async disableLogin(userId: string): Promise<void> {
    this.disabled.add(userId);
  }

  /** Like IAM's, it does not care whether the login was disabled. A login this fake never made is fine too. */
  async enableLogin(userId: string): Promise<void> {
    this.enabled.push(userId);
    this.disabled.delete(userId);
  }

  async findLoginUserId(input: {
    organizationId: string;
    loginId: string;
  }): Promise<string | null> {
    for (const [userId, user] of this.users) {
      if (
        user.organizationId === input.organizationId &&
        user.loginId.toLowerCase() === input.loginId.toLowerCase()
      ) {
        return userId;
      }
    }
    return null;
  }

  /** A sign-in reads the session values of the policy: nothing set means the defaults. */
  readPolicy(): Promise<PolicyLevelData> {
    return Promise.resolve({
      id: uuidv7(),
      version: 1,
      updatedAt: new Date(),
      updatedBy: 'test',
      overrides: {},
      values: {},
    });
  }

  savePolicy(): Promise<never> {
    return Promise.reject(new Error('policy is not used here'));
  }

  listNotices(): Promise<never> {
    return Promise.reject(new Error('notices are not used here'));
  }

  readNotice(): Promise<never> {
    return Promise.reject(new Error('notices are not used here'));
  }

  createNotice(): Promise<never> {
    return Promise.reject(new Error('notices are not used here'));
  }

  saveNotice(): Promise<never> {
    return Promise.reject(new Error('notices are not used here'));
  }

  changePassword(): Promise<never> {
    return Promise.reject(new Error('passwords are not used here'));
  }

  takeSignInEvents(): Promise<never[]> {
    return Promise.resolve([]);
  }

  acknowledgeSignInEvents(): Promise<void> {
    return Promise.resolve();
  }

  readPasswordChangedAt(): Promise<null> {
    return Promise.resolve(null);
  }

  countOtherSessions(): Promise<number> {
    return Promise.resolve(0);
  }

  endOtherSessions(): Promise<{ endedRefreshTokenIds: string[] }> {
    return Promise.resolve({ endedRefreshTokenIds: [] });
  }

  endSignIns(): Promise<void> {
    return Promise.resolve();
  }

  checkUnlockPassword(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  private issue(): { temporaryPassword: string; expiresAt: Date } {
    this.issued += 1;
    return {
      temporaryPassword: `TEMP-${this.issued}-${uuidv7().slice(-8)}`,
      expiresAt: new Date(Date.now() + 86_400_000),
    };
  }
}
