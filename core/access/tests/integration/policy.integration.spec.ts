import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import {
  IdentityDirectoryError,
  type IdentityDirectory,
  type PolicyLevelData,
  type SavePolicyInput,
} from '../../application/identity';
import { getPolicy, listApplications, updatePolicy } from '../../application/policy';
import { permissions, policyEdit, policyView } from '../../domain/permissions';
import { PRODUCT_KEY } from '../product-key';

const database = useTestDatabase();

describe('sign-in and session policy', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const resolver: ScopeResolver = {
    resolve: (auth) =>
      Promise.resolve({
        branchIds: auth.assignment.level === 'branch' ? [auth.assignment.branchId] : [],
        companyIds: [],
      }),
  };
  const everything = new Set(permissions.map((item) => permissionKey(item)));

  beforeEach(async () => {
    await database.reset();
  });

  it('reads the defaults of a customer that has set nothing, at version 0', async () => {
    const { deps } = setup();
    const view = await getPolicy(deps, principal(uuidv7()), {});
    expect(view.data).toMatchObject({ application: null, version: 0 });
    expect(view.data.values.idleMinutes).toEqual({ value: 5, source: 'default' });
    const web = await getPolicy(deps, principal(uuidv7()), { application: 'web' });
    expect(web.data.application).toBe('web');
  });

  it('refuses an application that does not exist, on read and on write', async () => {
    const { deps } = setup();
    await expect(
      getPolicy(deps, principal(uuidv7()), { application: 'kiosk' }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'application', message: expect.any(String) }],
    });
    await expect(
      updatePolicy(deps, principal(uuidv7()), {
        application: 'kiosk',
        values: { idleMinutes: 10 },
        version: 0,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
  });

  it('sets overrides, versions the level, and audits each change before and after', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const first = await updatePolicy(deps, actor, {
      application: null,
      values: { idleMinutes: 15, password: { minLength: 12 } },
      version: 0,
    });
    expect(first.data).toMatchObject({ application: null, version: 1 });
    expect(directory.get(tenantId, null)?.overrides).toEqual({
      idleMinutes: 15,
      'password.minLength': 12,
    });

    const second = await updatePolicy(deps, actor, {
      application: null,
      values: { idleMinutes: 20, password: { minLength: null } },
      version: 1,
    });
    expect(second.data).toMatchObject({ version: 2 });
    expect(directory.get(tenantId, null)?.overrides).toEqual({ idleMinutes: 20 });

    const level = directory.get(tenantId, null);
    const history = await historyFor(tenantId, actor.auth?.userId ?? '', level?.id ?? '');
    const changes = history.items.map((item) => [item.fieldName, item.before, item.after]);
    expect(changes).toEqual(
      expect.arrayContaining([
        ['idle_minutes', null, 15],
        ['password_min_length', null, 12],
        ['idle_minutes', 15, 20],
        ['password_min_length', 12, null],
      ]),
    );
  });

  it('keeps an application level apart from the customer level', async () => {
    const { deps } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    await updatePolicy(deps, actor, {
      application: null,
      values: { floor: { recentCount: 2 } },
      version: 0,
    });
    await updatePolicy(deps, actor, {
      application: 'mobile',
      values: { floor: { recentCount: 4 } },
      version: 0,
    });
    const customer = await getPolicy(deps, actor, {});
    const mobile = await getPolicy(deps, actor, { application: 'mobile' });
    expect(customer.data.values['floor.recentCount']).toEqual({ value: 2, source: 'customer' });
    expect(mobile.data.values['floor.recentCount']).toEqual({ value: 4, source: 'application' });
    expect(mobile.data.version).toBe(1);
  });

  it('refuses each value out of range with one field entry, and saves nothing', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    await expect(
      updatePolicy(deps, principal(tenantId), {
        application: null,
        values: {
          idleMinutes: 481,
          absoluteHours: 25,
          warnSeconds: 14,
          password: { minLength: 7 },
          throttle: { attempts: 5 },
        },
        version: 0,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'values.idleMinutes', message: expect.any(String) },
        { field: 'values.absoluteHours', message: expect.any(String) },
        { field: 'values.warnSeconds', message: expect.any(String) },
        { field: 'values.password.minLength', message: expect.any(String) },
      ],
    });
    expect(directory.get(tenantId, null)).toBeUndefined();
  });

  it('refuses a stale version as WRITE-003 and leaves the stored level alone', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    await updatePolicy(deps, actor, { application: null, values: { idleMinutes: 15 }, version: 0 });
    await expect(
      updatePolicy(deps, actor, { application: null, values: { idleMinutes: 99 }, version: 0 }),
    ).rejects.toMatchObject({ code: 'WRITE-003', conflict: { version: 1 } });
    expect(directory.get(tenantId, null)?.overrides).toEqual({ idleMinutes: 15 });
    expect(directory.get(tenantId, null)?.version).toBe(1);
  });

  it('answers a lost first save as WRITE-003 too', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    directory.beforeNextSave(() => {
      directory.seed(tenantId, null, { warnSeconds: 45 });
    });
    await expect(
      updatePolicy(deps, principal(tenantId), {
        application: null,
        values: { idleMinutes: 15 },
        version: 0,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    expect(directory.get(tenantId, null)?.overrides).toEqual({ warnSeconds: 45 });
  });

  it('never lets one customer read or change another, whatever the body names', async () => {
    const { deps, directory } = setup();
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    await updatePolicy(deps, principal(tenantA), {
      application: null,
      values: { idleMinutes: 15 },
      version: 0,
    });
    const read = await getPolicy(deps, principal(tenantB), {});
    expect(read.data.values.idleMinutes).toEqual({ value: 5, source: 'default' });

    await updatePolicy(deps, principal(tenantB), {
      application: null,
      values: { idleMinutes: 99 },
      version: 0,
      tenantId: tenantA,
      organizationId: tenantA,
    });
    expect(directory.get(tenantA, null)?.overrides).toEqual({ idleMinutes: 15 });
    expect(directory.get(tenantB, null)?.overrides).toEqual({ idleMinutes: 99 });
  });

  it('refuses a user without the key, and a user outside the corporate scope', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const without = (key: string) =>
      principal(tenantId, new Set([...everything].filter((item) => item !== key)));
    await expect(getPolicy(deps, without(permissionKey(policyView)), {})).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const body = { application: null, values: { idleMinutes: 15 }, version: 0 };
    await expect(
      updatePolicy(deps, without(permissionKey(policyEdit)), body),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    // Viewing is not editing.
    await expect(
      updatePolicy(deps, principal(tenantId, new Set([permissionKey(policyView)])), body),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    const branchId = uuidv7();
    const branch: AdminPrincipal = {
      loginId: 'EMP-1',
      permissions: everything,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'branch', branchId } },
      scope: { branchIds: [branchId], companyIds: [] },
    };
    await expect(getPolicy(deps, branch, {})).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(updatePolicy(deps, branch, body)).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(directory.get(tenantId, null)).toBeUndefined();
  });

  it('turns a refusal from IAM into WRITE-001', async () => {
    const { deps, directory } = setup();
    directory.failNextSave(new IdentityDirectoryError('values', 'IAM refused the value.'));
    await expect(
      updatePolicy(deps, principal(uuidv7()), {
        application: null,
        values: { idleMinutes: 15 },
        version: 0,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'values' }] });
  });

  it('lists the web and mobile applications', () => {
    expect(listApplications().data).toEqual([
      { id: 'web', name: 'Web app' },
      { id: 'mobile', name: 'Mobile app' },
    ]);
  });

  function setup(): { deps: AdminDeps; directory: PolicyDirectory } {
    const directory = new PolicyDirectory();
    const deps: AdminDeps = {
      db: database.app,
      catalogue,
      resolver,
      identity: directory,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
    };
    return { deps, directory };
  }

  function principal(tenantId: string, granted: ReadonlySet<string> = everything): AdminPrincipal {
    const userId = uuidv7();
    return {
      loginId: 'EMP-1',
      permissions: granted,
      auth: { tenantId, userId, assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
    };
  }

  function historyFor(tenantId: string, userId: string, entityId: string) {
    return withAuditedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: userId, label: 'EMP-1' },
      (tx) =>
        listRecordHistory(tx, { module: 'access', entity: 'policy', entityId, limit: 50 }, []),
    );
  }
});

interface StoredLevel {
  id: string;
  version: number;
  overrides: Record<string, number | boolean>;
  updatedBy: string;
  updatedAt: Date;
}

/**
 * IAM's policy store, in memory: rows keyed by organisation and application, and a save that checks
 * the version and writes as one step. It knows only the idle default; the real layering is tested
 * in `@loomtiq/iam`.
 */
class PolicyDirectory implements IdentityDirectory {
  private readonly levels = new Map<string, StoredLevel>();
  private before: (() => void) | null = null;
  private failure: Error | null = null;

  get(organizationId: string, application: string | null): StoredLevel | undefined {
    return this.levels.get(key(organizationId, application));
  }

  seed(
    organizationId: string,
    application: string | null,
    overrides: Record<string, number | boolean>,
  ) {
    this.levels.set(key(organizationId, application), {
      id: uuidv7(),
      version: 1,
      overrides,
      updatedBy: 'someone else',
      updatedAt: new Date(),
    });
  }

  beforeNextSave(run: () => void): void {
    this.before = run;
  }

  failNextSave(error: Error): void {
    this.failure = error;
  }

  readPolicy(input: {
    organizationId: string;
    application: string | null;
  }): Promise<PolicyLevelData> {
    return Promise.resolve(this.levelData(input.organizationId, input.application));
  }

  savePolicy(input: SavePolicyInput): Promise<PolicyLevelData | 'conflict'> {
    if (this.failure) {
      const failure = this.failure;
      this.failure = null;
      return Promise.reject(failure);
    }
    this.before?.();
    this.before = null;
    const current = this.get(input.organizationId, input.application);
    if ((current?.version ?? 0) !== input.expectedVersion) {
      return Promise.resolve('conflict');
    }
    const overrides = new Map(Object.entries(current?.overrides ?? {}));
    for (const [name, value] of Object.entries(input.patch)) {
      if (value === null) {
        overrides.delete(name);
      } else {
        overrides.set(name, value);
      }
    }
    this.levels.set(key(input.organizationId, input.application), {
      id: current?.id ?? uuidv7(),
      version: (current?.version ?? 0) + 1,
      overrides: Object.fromEntries(overrides),
      updatedBy: input.updatedBy,
      updatedAt: new Date(),
    });
    return Promise.resolve(this.levelData(input.organizationId, input.application));
  }

  private levelData(organizationId: string, application: string | null): PolicyLevelData {
    const own = this.get(organizationId, application);
    const customer = this.get(organizationId, null);
    const names = new Set([
      'idleMinutes',
      ...Object.keys(customer?.overrides ?? {}),
      ...Object.keys(own?.overrides ?? {}),
    ]);
    const values: PolicyLevelData['values'] = {};
    for (const name of names) {
      const fromApplication = application === null ? undefined : own?.overrides[name];
      const fromCustomer = customer?.overrides[name];
      if (fromApplication !== undefined) {
        values[name] = { value: fromApplication, source: 'application' };
      } else if (fromCustomer !== undefined) {
        values[name] = { value: fromCustomer, source: 'customer' };
      } else {
        values[name] = { value: 5, source: 'default' };
      }
    }
    return {
      id: own?.id ?? uuidv7(),
      version: own?.version ?? 0,
      updatedAt: own?.updatedAt ?? new Date(0),
      updatedBy: own?.updatedBy ?? '',
      overrides: { ...own?.overrides },
      values,
    };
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
  createLogin(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  issueTemporaryPassword(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  updateLogin(): Promise<void> {
    return Promise.resolve();
  }
  discardLogin(): Promise<void> {
    return Promise.resolve();
  }
  revokeSessions(): Promise<void> {
    return Promise.resolve();
  }
  disableLogin(): Promise<void> {
    return Promise.resolve();
  }
  enableLogin(): Promise<void> {
    return Promise.resolve();
  }
  findLoginUserId(): Promise<string | null> {
    return Promise.resolve(null);
  }
  changePassword(): Promise<never> {
    return Promise.reject(new Error('not used'));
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
}

function key(organizationId: string, application: string | null): string {
  return `${organizationId}:${application ?? ''}`;
}
