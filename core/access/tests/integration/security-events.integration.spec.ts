import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { SecurityEventPageData } from '@loomtiq/contracts';
import {
  blockExitedUser,
  createUser,
  deactivateUser,
  resetUserPassword,
  updateRole,
  updateUser,
  type AdminDeps,
  type AdminPrincipal,
} from '../../application/admin';
import { grantScopeSwitch } from '../../application/grants';
import type { IdentityDirectory } from '../../application/identity';
import { listSecurityEvents } from '../../application/security-events';
import {
  permissions,
  securityEventsView,
  usersEdit,
  usersSave,
  userExitEdit,
} from '../../domain/permissions';
import { role, rolePermission, scopeAssignment } from '../../infra/schema';
import { findUser, insertUser } from '../../infra/repository';
import { PRODUCT_KEY } from '../product-key';

const database = useTestDatabase();
const manageUsers = [permissionKey(usersSave), permissionKey(usersEdit)];
const viewKey = permissionKey(securityEventsView);

describe('security audit log', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const granted = new Set(permissions.map((item) => permissionKey(item)));
  const resolver: ScopeResolver = {
    async resolve(auth) {
      return auth.assignment.level === 'branch'
        ? { branchIds: [auth.assignment.branchId], companyIds: [] }
        : { branchIds: [], companyIds: [] };
    },
  };
  const identity: IdentityDirectory = {
    createLogin: () =>
      Promise.resolve({ userId: uuidv7(), temporaryPassword: 'TEMP-1', expiresAt: new Date() }),
    issueTemporaryPassword: () =>
      Promise.resolve({ temporaryPassword: 'TEMP-2', expiresAt: new Date() }),
    updateLogin: () => Promise.resolve(),
    discardLogin: () => Promise.resolve(),
    revokeSessions: () => Promise.resolve(),
    disableLogin: () => Promise.resolve(),
    enableLogin: () => Promise.resolve(),
    findLoginUserId: () => Promise.resolve(null),
    listNotices: () => Promise.reject(new Error('notices are not used here')),
    readNotice: () => Promise.reject(new Error('notices are not used here')),
    createNotice: () => Promise.reject(new Error('notices are not used here')),
    saveNotice: () => Promise.reject(new Error('notices are not used here')),
  } as unknown as IdentityDirectory;
  let deps: AdminDeps;

  beforeEach(async () => {
    await database.reset();
    deps = {
      db: database.app,
      catalogue,
      resolver,
      identity,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
    };
  });

  function principal(tenantId: string, userId: string, keys = granted): AdminPrincipal {
    return {
      loginId: `E-${userId.slice(-6)}`,
      permissions: keys,
      auth: { tenantId, userId, assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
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

  /** Seeds without audit rows: the events under test come from the real writers only. */
  async function seedManager(tenantId: string, code: string, roleCode = 'owner') {
    const userId = uuidv7();
    const roleId = uuidv7();
    await scoped(tenantId, userId, async (tx) => {
      await tx.insert(role).values({
        id: roleId,
        tenantId,
        code: roleCode,
        name: 'Owner',
        createdBy: userId,
        updatedBy: userId,
      });
      for (const key of [...manageUsers, viewKey]) {
        await tx.insert(rolePermission).values({
          tenantId,
          roleId,
          permissionKey: key,
          createdBy: userId,
          updatedBy: userId,
        });
      }
      await insertUser(tx, { tenantId, userId, loginId: code, displayName: `Name ${code}` });
      await tx.insert(scopeAssignment).values({
        tenantId,
        userId,
        roleId,
        level: 'corporate',
        branchId: null,
        companyId: null,
        createdBy: userId,
        updatedBy: userId,
      });
    });
    return { userId, roleId };
  }

  const window = () => ({
    from: new Date(Date.now() - 3_600_000).toISOString(),
    to: new Date(Date.now() + 3_600_000).toISOString(),
  });

  async function list(
    tenantId: string,
    actorId: string,
    query: Record<string, unknown> = {},
  ): Promise<SecurityEventPageData> {
    const result = await listSecurityEvents(deps, principal(tenantId, actorId), {
      ...window(),
      ...query,
    });
    return result.data;
  }

  function newUser(code: string, roleId: string) {
    return {
      employeeCode: code,
      displayName: `Name ${code}`,
      identityCheck: {
        checkedBy: 'Desk Dev',
        method: 'id-card-seen',
        checkedAt: new Date(Date.now() - 60_000).toISOString(),
      },
      assignments: [{ level: 'corporate' as const, roleId }],
    };
  }

  it('shows each event that is written today, as the activity the log names', async () => {
    const tenantId = uuidv7();
    const admin = await seedManager(tenantId, 'ADMIN-1');
    const second = await seedManager(tenantId, 'ADMIN-2', 'second');
    const actor = principal(tenantId, admin.userId);

    const created = await createUser(deps, actor, newUser('EMP-ADA', admin.roleId));
    const adaId = (created.data as { id: string }).id;
    await resetUserPassword(deps, actor, adaId, {
      commandId: uuidv7(),
      identityCheck: newUser('x', admin.roleId).identityCheck,
    });
    await updateRole(deps, actor, second.roleId, {
      name: 'Second',
      version: 1,
      permissionKeys: [...manageUsers, viewKey, 'access.roles.view'],
    });
    await deactivateUser(deps, actor, second.userId, { version: 1 });
    const switcher = await scoped(tenantId, admin.userId, (tx) => findUser(tx, admin.userId));
    await grantScopeSwitch(
      { db: database.app, catalogue, resolver, runtime: { bootstrapOwner: false } },
      {
        auth: { tenantId, userId: admin.userId, assignment: { level: 'corporate' } },
        granted,
        scope: { branchIds: [], companyIds: [] },
        loginId: 'ADMIN-1',
        expectedVersion: switcher?.version ?? 1,
        focus: { level: 'branch', branchId: uuidv7(), companyId: null },
      },
    );
    const exit = await createUser(deps, actor, newUser('EMP-GONE', admin.roleId));
    const goneId = (exit.data as { id: string }).id;
    const systemId = uuidv7();
    await blockExitedUser(
      {
        db: database.app,
        catalogue,
        resolver,
        identity,
        auth: { tenantId, userId: systemId, assignment: { level: 'corporate' } },
        granted: new Set([permissionKey(userExitEdit)]),
        actor: { type: 'system', id: systemId, label: 'system: employment exit' },
      },
      { employeeCode: 'EMP-GONE', workforceStatus: 'inactive', eventId: uuidv7() },
    );
    // A profile edit, and a stale save, are not security events.
    const before = await list(tenantId, admin.userId);
    await updateUser(deps, actor, adaId, {
      ...newUser('EMP-ADA', admin.roleId),
      displayName: 'Ada Renamed',
      version: 1,
    });
    await expect(
      updateUser(deps, actor, adaId, { ...newUser('EMP-ADA', admin.roleId), version: 1 }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    expect((await list(tenantId, admin.userId)).total).toBe(before.total);

    const all = await list(tenantId, admin.userId);
    const details = (activity: string) =>
      all.rows.filter((row) => row.activity === activity).map((row) => row.detail);
    expect(new Set(all.rows.map((row) => row.activity))).toEqual(
      new Set(['access-change', 'password-change', 'branch-change', 'exit-restriction']),
    );
    expect(details('password-change').sort()).toEqual(
      [
        'Password reset by E-' + admin.userId.slice(-6),
        `Temporary password issued by E-${admin.userId.slice(-6)}`,
        `Temporary password issued by E-${admin.userId.slice(-6)}`,
      ].sort(),
    );
    expect(details('branch-change')).toEqual(['Active branch changed']);
    expect(details('exit-restriction')).toEqual([
      'Access blocked after the employee left, Workforce status inactive',
    ]);
    const access = details('access-change');
    expect(access).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^User created by /),
        expect.stringMatching(/^Access assignment added by /),
        'Rights of role second changed by E-' + admin.userId.slice(-6),
        expect.stringMatching(/^User deactivated by /),
      ]),
    );

    const exitRow = all.rows.find((row) => row.activity === 'exit-restriction');
    expect(exitRow).toMatchObject({
      employeeCode: 'EMP-GONE',
      employeeName: 'Name EMP-GONE',
      client: null,
    });
    expect(exitRow?.changes).toEqual([
      { label: 'Employee code', before: null, after: 'EMP-GONE' },
      { label: 'Workforce status', before: null, after: 'Inactive' },
      { label: 'Blocked at', before: null, after: expect.any(String) },
    ]);
    const branchRow = all.rows.find((row) => row.activity === 'branch-change');
    expect(branchRow).toMatchObject({
      employeeCode: 'ADMIN-1',
    });
    expect(branchRow?.changes).toEqual(
      expect.arrayContaining([
        { label: 'Working level', before: null, after: 'Branch' },
        { label: 'Active branch', before: null, after: expect.any(String) },
      ]),
    );
    const deactivated = all.rows.find((row) => row.detail.startsWith('User deactivated'));
    expect(deactivated?.changes).toEqual([{ label: 'Active', before: 'Yes', after: 'No' }]);
    const roleRow = all.rows.find((row) => row.detail.startsWith('Rights of role'));
    expect(roleRow).toMatchObject({ employeeCode: null, employeeName: null });
    // Each right that moved is listed by its label, with Yes or No, and no stored name or JSON shows.
    expect(roleRow?.changes).toEqual([{ label: 'View roles', before: 'No', after: 'Yes' }]);
    for (const row of all.rows) {
      for (const change of row.changes) {
        expect(change.label).not.toMatch(/_/);
        expect([change.before, change.after]).not.toContain('true');
        expect([change.before, change.after]).not.toContain('false');
      }
    }
    expect(goneId).toBeTruthy();
    for (const row of all.rows) {
      expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(new Date(row.at).toISOString()).toBe(row.at);
    }
  });

  it('filters by activity, by employee, and by the instant range', async () => {
    const tenantId = uuidv7();
    const admin = await seedManager(tenantId, 'ADMIN-1');
    const actor = principal(tenantId, admin.userId);
    const ada = await createUser(deps, actor, newUser('EMP-ADA', admin.roleId));
    await createUser(deps, actor, newUser('EMP-BOB', admin.roleId));
    await resetUserPassword(deps, actor, (ada.data as { id: string }).id, {
      commandId: uuidv7(),
      identityCheck: newUser('x', admin.roleId).identityCheck,
    });

    const passwords = await list(tenantId, admin.userId, { activity: 'password-change' });
    expect(passwords.total).toBe(3);
    expect(passwords.rows.every((row) => row.activity === 'password-change')).toBe(true);

    const adaOnly = await list(tenantId, admin.userId, { employeeCode: 'emp-ada' });
    expect(adaOnly.total).toBeGreaterThan(0);
    expect(adaOnly.rows.every((row) => row.employeeCode === 'EMP-ADA')).toBe(true);
    expect(adaOnly.rows.map((row) => row.activity).sort()).toEqual([
      'access-change',
      'access-change',
      'password-change',
      'password-change',
    ]);
    const adaPasswords = await list(tenantId, admin.userId, {
      employeeCode: 'EMP-ADA',
      activity: 'password-change',
    });
    expect(adaPasswords.total).toBe(2);
    expect((await list(tenantId, admin.userId, { employeeCode: 'EMP-NOBODY' })).total).toBe(0);

    // Activities nothing writes yet are valid and empty.
    for (const activity of ['login', 'logout', 'failed-login', 'year-change', 'activity']) {
      expect(await list(tenantId, admin.userId, { activity })).toEqual({ rows: [], total: 0 });
    }

    const past = {
      from: new Date(Date.now() - 7_200_000).toISOString(),
      to: new Date(Date.now() - 3_600_000).toISOString(),
    };
    expect(await list(tenantId, admin.userId, past)).toEqual({ rows: [], total: 0 });
    const future = {
      from: new Date(Date.now() + 3_600_000).toISOString(),
      to: new Date(Date.now() + 7_200_000).toISOString(),
    };
    expect(await list(tenantId, admin.userId, future)).toEqual({ rows: [], total: 0 });
  });

  it('pages newest first and counts events, not stored rows', async () => {
    const tenantId = uuidv7();
    const admin = await seedManager(tenantId, 'ADMIN-1');
    const actor = principal(tenantId, admin.userId);
    // Each new user is three events: the user, the assignment and the first password.
    for (let index = 0; index < 9; index += 1) {
      await createUser(deps, actor, newUser(`EMP-${index}`, admin.roleId));
    }
    const first = await list(tenantId, admin.userId, { pageSize: 25 });
    expect(first.total).toBe(27);
    expect(first.rows).toHaveLength(25);
    const second = await list(tenantId, admin.userId, { pageSize: 25, page: 2 });
    expect(second.total).toBe(27);
    expect(second.rows).toHaveLength(2);
    const ids = [...first.rows, ...second.rows].map((row) => row.id);
    expect(new Set(ids).size).toBe(27);
    const times = [...first.rows, ...second.rows].map((row) => Date.parse(row.at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    // The default page size is 50.
    expect((await list(tenantId, admin.userId)).rows).toHaveLength(27);
    expect((await list(tenantId, admin.userId, { page: 3, pageSize: 25 })).rows).toEqual([]);
  });

  it('refuses a range over 92 days, a bad page size, and other bad input, with the fields', async () => {
    const tenantId = uuidv7();
    const admin = await seedManager(tenantId, 'ADMIN-1');
    const from = '2026-01-01T00:00:00.000Z';
    const refused = (query: Record<string, unknown>, field: string) =>
      expect(
        listSecurityEvents(deps, principal(tenantId, admin.userId), query),
      ).rejects.toMatchObject({ code: 'WRITE-001', fields: [expect.objectContaining({ field })] });
    await expect(
      listSecurityEvents(deps, principal(tenantId, admin.userId), {
        from,
        to: '2026-04-03T00:00:00.000Z',
      }),
    ).resolves.toMatchObject({ data: { total: 0 } });
    await refused({ from, to: '2026-04-04T00:00:01.000Z' }, 'to');
    await refused({ from, to: '2026-01-02T00:00:00.000Z', pageSize: 30 }, 'pageSize');
    await refused({ from, to: '2026-01-02T00:00:00.000Z', pageSize: 0 }, 'pageSize');
    await refused({ from, to: '2026-01-02T00:00:00.000Z', page: 0 }, 'page');
    await refused({ from, to: '2026-01-02T00:00:00.000Z', activity: 'logon' }, 'activity');
    await refused({ from: '2026-01-02T00:00:00.000Z', to: from }, 'to');
    await refused({ from: 'yesterday', to: from }, 'from');
    await refused({ to: from }, 'from');
  });

  it('refuses a caller without the key, and a branch user who holds it', async () => {
    const tenantId = uuidv7();
    const admin = await seedManager(tenantId, 'ADMIN-1');
    const without = new Set([...granted].filter((key) => key !== viewKey));
    await expect(
      listSecurityEvents(deps, principal(tenantId, admin.userId, without), window()),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    const branchId = uuidv7();
    await expect(
      listSecurityEvents(
        deps,
        {
          loginId: 'B-1',
          permissions: granted,
          auth: { tenantId, userId: admin.userId, assignment: { level: 'branch', branchId } },
          scope: { branchIds: [branchId], companyIds: [] },
        },
        window(),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      listSecurityEvents(
        deps,
        { loginId: 'X', permissions: granted, auth: null, scope: null },
        window(),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });

  it('shows a tenant only its own events, through row-level security', async () => {
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    const adminA = await seedManager(tenantA, 'ADMIN-A');
    const adminB = await seedManager(tenantB, 'ADMIN-B');
    await createUser(deps, principal(tenantA, adminA.userId), newUser('EMP-A', adminA.roleId));
    await createUser(deps, principal(tenantB, adminB.userId), newUser('EMP-B1', adminB.roleId));
    await createUser(deps, principal(tenantB, adminB.userId), newUser('EMP-B2', adminB.roleId));

    const seenByA = await list(tenantA, adminA.userId);
    const seenByB = await list(tenantB, adminB.userId);
    expect(seenByA.total).toBe(3);
    expect(seenByB.total).toBe(6);
    const codesA = seenByA.rows.map((row) => row.employeeCode);
    expect(codesA.every((code) => code === 'EMP-A')).toBe(true);
    expect(seenByB.rows.map((row) => row.employeeCode)).not.toContain('EMP-A');
    // Asking for the other tenant's employee finds nothing, and tenant ids in the query are ignored.
    expect((await list(tenantA, adminA.userId, { employeeCode: 'EMP-B1' })).total).toBe(0);
    expect(
      (await list(tenantA, adminA.userId, { tenantId: tenantB, employeeCode: 'EMP-B2' })).total,
    ).toBe(0);
  });
});
