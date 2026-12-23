import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import {
  PermissionCatalogue,
  createAccessTokenVerifier,
  permissionKey,
  type AccessTokenVerifier,
} from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { permissions as accessPermissions, type IdentityDirectory } from '@loomtiq/access';
import {
  createEmployee,
  permissions as workforcePermissions,
  setEmployeeStatus,
  type WorkforceWriteDeps,
} from '@loomtiq/workforce';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule, EMPLOYMENT_EXIT_CONSUMER } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';
import {
  EMPLOYMENT_EXIT_ACTOR_ID,
  EmploymentExitConsumer,
} from '../system/employment-exit-consumer';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

describe('Workforce exit blocks access', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let resolver: ScopeResolver;
  let verifier: AccessTokenVerifier;
  let env: AppEnv;
  let failIam = false;
  let hangIam = false;
  /** While set, an IAM call waits for it, after calling `onIamWait`. */
  let iamGate: Promise<void> | null = null;
  let onIamWait: () => void = () => undefined;
  const disabled: string[] = [];
  const enabled: string[] = [];
  const reports: string[] = [];
  const hookCalls: string[] = [];
  /** IAM logins by `<tenant>:<lower-case employee code>`. */
  const iamLogins = new Map<string, string>();
  const catalogue = new PermissionCatalogue();
  catalogue.register([...workforcePermissions, ...accessPermissions]);

  async function iamCall(): Promise<void> {
    if (hangIam) {
      return new Promise<void>(() => undefined);
    }
    if (failIam) {
      throw new Error('IAM is down');
    }
    if (iamGate) {
      onIamWait();
      await iamGate;
    }
  }

  const identity: IdentityDirectory = {
    createLogin: () => Promise.reject(new Error('not used')),
    issueTemporaryPassword: () => Promise.reject(new Error('not used')),
    updateLogin: () => Promise.resolve(),
    discardLogin: () => Promise.resolve(),
    revokeSessions: () => Promise.resolve(),
    disableLogin: async (userId) => {
      await iamCall();
      disabled.push(userId);
    },
    enableLogin: async (userId) => {
      await iamCall();
      enabled.push(userId);
    },
    findLoginUserId: async (input) => {
      await iamCall();
      return iamLogins.get(`${input.organizationId}:${input.loginId.toLowerCase()}`) ?? null;
    },
    readPolicy: () => Promise.reject(new Error('policy is not used here')),
    savePolicy: () => Promise.reject(new Error('policy is not used here')),
    listNotices: () => Promise.reject(new Error('notices is not used here')),
    readNotice: () => Promise.reject(new Error('notices is not used here')),
    createNotice: () => Promise.reject(new Error('notices is not used here')),
    saveNotice: () => Promise.reject(new Error('notices is not used here')),
    changePassword: () => Promise.reject(new Error('passwords are not used here')),
    takeSignInEvents: () => Promise.resolve([]),
    acknowledgeSignInEvents: () => Promise.resolve(),
    readPasswordChangedAt: () => Promise.resolve(null),
    countOtherSessions: () => Promise.resolve(0),
    endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
    endSignIns: () => Promise.resolve(),
    checkUnlockPassword: () => Promise.reject(new Error('not used')),
  };

  function home(): SeededTenant {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('the fixture needs a tenant');
    }
    return tenant;
  }

  function away(): SeededTenant {
    const tenant = database.fixture.tenants[1];
    if (!tenant) {
      throw new Error('the fixture needs a second tenant');
    }
    return tenant;
  }

  function consumer(options: { iamTimeoutMs?: number } = {}): EmploymentExitConsumer {
    return new EmploymentExitConsumer({
      db: database.app,
      catalogue,
      resolver,
      identity,
      tenants: () => Promise.resolve([home().id]),
      onUserDeactivated: (_tx: AppDatabase, userId) => {
        hookCalls.push(userId);
        return Promise.resolve();
      },
      report: (message) => {
        reports.push(message);
      },
      ...options,
    });
  }

  function workforceDeps(): WorkforceWriteDeps {
    const head = home().users.corporate;
    return {
      db: database.app,
      auth: { tenantId: head.tenantId, userId: head.id, assignment: head.assignment },
      resolver,
      catalogue,
      granted: new Set(workforcePermissions.map(permissionKey)),
      actor: { type: 'user', id: head.id, label: head.email },
    };
  }

  async function hire(code: string): Promise<{ code: string; version: number }> {
    const tenant = home();
    const company = tenant.companies[0];
    const branch = tenant.branches.find((item) => item.companyId === company?.id);
    if (!company || !branch) {
      throw new Error('the fixture needs a company with a branch');
    }
    const created = await createEmployee(workforceDeps(), {
      code,
      fullName: `Employee ${code}`,
      designation: 'Plant manager',
      dateOfJoining: '2024-04-01',
      workEmail: `${code}@example.com`,
      mobile: '+91 98765 43210',
      companyId: company.id,
      homeBranchId: branch.id,
    });
    return created.data;
  }

  async function changeStatus(
    employee: { code: string; version: number },
    status: 'active' | 'inactive',
  ): Promise<number> {
    const result = await setEmployeeStatus(workforceDeps(), employee.code, {
      status,
      reason: status === 'inactive' ? 'Left' : 'Rehired',
      effectiveOn: '2026-11-15',
      version: employee.version,
    });
    return result.data.version;
  }

  async function tokenFor(code: string, tenantId = home().id): Promise<string> {
    const userId = userIdOf(code, tenantId);
    return issuer.issueAccessToken({ id: userId, tenantId, loginId: code });
  }

  /** The user row is made on the first request, as it is for a person signing in. */
  async function request(code: string, tenantId = home().id): Promise<Response> {
    const token = await tokenFor(code, tenantId);
    return fetch(`${baseUrl}/auth/menu`, { headers: { authorization: `Bearer ${token}` } });
  }

  const knownUsers = new Map<string, string>();
  function userIdOf(code: string, tenantId = home().id): string {
    const key = `${tenantId}:${code}`;
    const existing = knownUsers.get(key);
    if (existing) {
      return existing;
    }
    const created = uuidv7();
    knownUsers.set(key, created);
    return created;
  }

  async function sql<T extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> {
    const client = new Client({ connectionString: database.adminUrl });
    await client.connect();
    try {
      return (await client.query(text, values)).rows as T[];
    } finally {
      await client.end();
    }
  }

  async function userActive(code: string): Promise<boolean | null> {
    const rows = await sql<{ active: boolean }>(
      'select active from access.app_user where tenant_id = $1 and employee_code = $2',
      [home().id, code],
    );
    return rows[0]?.active ?? null;
  }

  async function userVersion(code: string): Promise<number> {
    const rows = await sql<{ version: number }>(
      'select version from access.app_user where tenant_id = $1 and employee_code = $2',
      [home().id, code],
    );
    const version = rows[0]?.version;
    if (version === undefined) {
      throw new Error(`no user ${code}`);
    }
    return version;
  }

  async function unprocessedEvents(): Promise<number> {
    const rows = await sql<{ n: string }>(
      'select count(*) as n from workforce.employment_event where processed_at is null',
    );
    return Number(rows[0]?.n);
  }

  async function systemAuditRows(): Promise<
    { entity: string; field_name: string; after_value: unknown; actor_id: string }[]
  > {
    return sql(
      `select entity, field_name, after_value, actor_id
         from audit.audit_entry
        where tenant_id = $1 and actor_type = 'system'
        order by occurred_at, field_name`,
      [home().id],
    );
  }

  function lastManagerReports(): string[] {
    return reports.filter((message) => message.includes('has no active corporate user'));
  }

  beforeAll(async () => {
    resolver = orgScopeResolver(database.app);
    issuer = await createTestIssuer();
    verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    env = {
      NODE_ENV: 'development',
      PORT: 0,
      DATABASE_URL: database.appUrl,
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      iamIssuer: issuer.issuer,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      AUTH_WEB_ORIGIN: webOrigin,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
      BACKGROUND_WORKERS: 'off',
    };
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver, identity },
      }),
      { logger: false },
    );
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The api did not bind a TCP port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    failIam = false;
    hangIam = false;
    iamGate = null;
    onIamWait = () => undefined;
    disabled.length = 0;
    enabled.length = 0;
    reports.length = 0;
    hookCalls.length = 0;
    iamLogins.clear();
    knownUsers.clear();
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses the next request at once, then the consumer blocks the user and disables IAM', async () => {
    const employee = await hire('104382');
    expect((await request('104382')).status).toBe(200);
    expect(await userActive('104382')).toBe(true);

    await changeStatus(employee, 'inactive');
    const refused = await request('104382');
    expect(refused.status).toBe(403);
    await expect(refused.json()).resolves.toMatchObject({ code: 'AUTH-010' });
    expect(await userActive('104382')).toBe(true);
    expect(disabled).toHaveLength(0);
    expect(await unprocessedEvents()).toBe(1);

    const summary = await consumer().runOnce();

    expect(summary).toEqual({ processed: 1, failed: 0 });
    expect(await userActive('104382')).toBe(false);
    expect(disabled).toEqual([userIdOf('104382')]);
    expect(hookCalls).toEqual([userIdOf('104382')]);
    expect(await unprocessedEvents()).toBe(0);

    const rows = await sql<{
      module: string;
      entity: string;
      field_name: string;
      after_value: unknown;
      actor_type: string;
      actor_id: string;
      actor_label: string;
    }>(
      `select module, entity, field_name, after_value, actor_type, actor_id, actor_label
         from audit.audit_entry
        where tenant_id = $1 and actor_type = 'system'
        order by occurred_at, field_name`,
      [home().id],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.actor_id).toBe(EMPLOYMENT_EXIT_ACTOR_ID);
      expect(row.actor_label).toBe('system: employment exit');
    }
    const byEntity = (entity: string) => rows.filter((row) => row.entity === entity);
    expect(byEntity('app_user').map((row) => [row.field_name, row.after_value])).toContainEqual([
      'active',
      false,
    ]);
    expect(byEntity('employment_event').map((row) => row.field_name)).toContain('processed_at');
    expect(
      Object.fromEntries(
        byEntity('employee_exit_restriction').map((row) => [row.field_name, row.after_value]),
      ),
    ).toMatchObject({ employee_code: '104382', hr_status: 'inactive' });
    expect(
      byEntity('employee_exit_restriction').some((row) => row.field_name === 'blocked_at'),
    ).toBe(true);
  });

  it('leaves the event unprocessed when IAM fails and finishes it on a later run', async () => {
    const employee = await hire('104382');
    await request('104382');
    await changeStatus(employee, 'inactive');

    failIam = true;
    const failed = await consumer().runOnce();
    expect(failed).toEqual({ processed: 0, failed: 1 });
    expect(await unprocessedEvents()).toBe(1);
    expect(await userActive('104382')).toBe(true);

    failIam = false;
    const retried = await consumer().runOnce();
    expect(retried).toEqual({ processed: 1, failed: 0 });
    expect(await unprocessedEvents()).toBe(0);
    expect(await userActive('104382')).toBe(false);
    expect(disabled).toHaveLength(1);
  });

  it('gives up on an IAM call that does not answer in time, and keeps the event', async () => {
    const employee = await hire('104382');
    await request('104382');
    await changeStatus(employee, 'inactive');

    hangIam = true;
    const summary = await consumer({ iamTimeoutMs: 50 }).runOnce();

    expect(summary).toEqual({ processed: 0, failed: 1 });
    expect(reports.some((message) => message.includes('did not answer within 50 ms'))).toBe(true);
    expect(await unprocessedEvents()).toBe(1);
    expect(await userActive('104382')).toBe(true);
  });

  it('processes each event once when two consumers run together', async () => {
    const codes = ['201', '202', '203', '204'];
    for (const code of codes) {
      const employee = await hire(code);
      await request(code);
      await changeStatus(employee, 'inactive');
    }

    const [first, second] = await Promise.all([consumer().runOnce(), consumer().runOnce()]);

    expect(first.processed + second.processed).toBe(codes.length);
    expect(first.failed + second.failed).toBe(0);
    expect(await unprocessedEvents()).toBe(0);
    expect(disabled).toHaveLength(codes.length);
    expect(new Set(disabled).size).toBe(codes.length);
    const restrictions = await sql<{ n: string }>(
      `select count(*) as n from audit.audit_entry
        where tenant_id = $1 and entity = 'employee_exit_restriction' and field_name = 'employee_code'`,
      [home().id],
    );
    expect(Number(restrictions[0]?.n)).toBe(codes.length);
  });

  it('does not re-enable a user when Workforce makes the employee active again', async () => {
    const employee = await hire('104382');
    await request('104382');
    const inactiveVersion = await changeStatus(employee, 'inactive');
    await consumer().runOnce();
    expect(await userActive('104382')).toBe(false);
    expect(disabled).toHaveLength(1);

    await changeStatus({ code: employee.code, version: inactiveVersion }, 'active');
    const summary = await consumer().runOnce();

    expect(summary).toEqual({ processed: 1, failed: 0 });
    expect(await userActive('104382')).toBe(false);
    expect(disabled).toHaveLength(1);
    expect(enabled).toHaveLength(0);
    expect(await unprocessedEvents()).toBe(0);
    expect((await request('104382')).status).toBe(403);
  });

  it('blocks nothing for an exit Workforce undid before the consumer ran', async () => {
    const employee = await hire('104382');
    await request('104382');
    const inactiveVersion = await changeStatus(employee, 'inactive');
    await changeStatus({ code: employee.code, version: inactiveVersion }, 'active');

    const summary = await consumer().runOnce();

    expect(summary).toEqual({ processed: 2, failed: 0 });
    expect(await unprocessedEvents()).toBe(0);
    expect(await userActive('104382')).toBe(true);
    expect(disabled).toHaveLength(0);
    expect(hookCalls).toHaveLength(0);
    expect((await request('104382')).status).toBe(200);
  });

  it('disables the IAM login of an employee with no ERP user, and marks the event either way', async () => {
    const withLogin = await hire('300');
    const withoutLogin = await hire('301');
    const iamUserId = uuidv7();
    iamLogins.set(`${home().id}:300`, iamUserId);
    await changeStatus(withLogin, 'inactive');
    await changeStatus(withoutLogin, 'inactive');

    const summary = await consumer().runOnce();

    expect(summary).toEqual({ processed: 2, failed: 0 });
    expect(disabled).toEqual([iamUserId]);
    expect(hookCalls).toHaveLength(0);
    expect(await unprocessedEvents()).toBe(0);
  });

  it('records the restriction and disables IAM for a user who is already inactive', async () => {
    const employee = await hire('104382');
    await request('104382');
    await sql(
      'update access.app_user set active = false where tenant_id = $1 and employee_code = $2',
      [home().id, '104382'],
    );
    await changeStatus(employee, 'inactive');

    const summary = await consumer().runOnce();

    expect(summary).toEqual({ processed: 1, failed: 0 });
    expect(disabled).toEqual([userIdOf('104382')]);
    expect(hookCalls).toHaveLength(0);
    const rows = await systemAuditRows();
    expect(rows.filter((row) => row.entity === 'app_user')).toEqual([]);
    expect(
      Object.fromEntries(
        rows
          .filter((row) => row.entity === 'employee_exit_restriction')
          .map((row) => [row.field_name, row.after_value]),
      ),
    ).toMatchObject({ employee_code: '104382', hr_status: 'inactive' });
  });

  it('tells operations when the last user who can manage users exits', async () => {
    const admin = await hire('ADM-1');
    const clerk = await hire('CLK-1');
    // The first user in a development tenant is made the owner.
    expect((await request('ADM-1')).status).toBe(200);
    await request('CLK-1');

    await changeStatus(clerk, 'inactive');
    await consumer().runOnce();
    expect(await userActive('CLK-1')).toBe(false);
    expect(lastManagerReports()).toEqual([]);

    await changeStatus(admin, 'inactive');
    await consumer().runOnce();
    expect(await userActive('ADM-1')).toBe(false);
    expect(lastManagerReports()).toHaveLength(1);
    expect(lastManagerReports()[0]).toContain('ADM-1');
  });

  it('matches an employee code in another case, over HTTP and in the consumer', async () => {
    const employee = await hire('AB-12');
    expect((await request('ab-12')).status).toBe(200);

    await changeStatus(employee, 'inactive');
    expect((await request('ab-12')).status).toBe(403);
    const summary = await consumer().runOnce();

    expect(summary).toEqual({ processed: 1, failed: 0 });
    expect(await userActive('ab-12')).toBe(false);
    expect(disabled).toEqual([userIdOf('ab-12')]);
  });

  it('reactivates an exited user, and enables the login, only once Workforce makes them active', async () => {
    await hire('ADM-1');
    const leaver = await hire('X-1');
    const owner = await tokenFor('ADM-1');
    expect((await request('ADM-1')).status).toBe(200);
    await request('X-1');
    const inactiveVersion = await changeStatus(leaver, 'inactive');
    await consumer().runOnce();
    expect(await userActive('X-1')).toBe(false);

    const reactivate = async () =>
      fetch(`${baseUrl}/v1/access/users/${userIdOf('X-1')}/reactivate`, {
        method: 'POST',
        headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
        body: JSON.stringify({ version: await userVersion('X-1') }),
      });
    const refused = await reactivate();
    expect(refused.status).toBe(400);
    await expect(refused.json()).resolves.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'employee' }],
    });
    expect(await userActive('X-1')).toBe(false);
    expect(enabled).toEqual([]);

    await changeStatus({ code: leaver.code, version: inactiveVersion }, 'active');
    expect((await reactivate()).status).toBe(200);
    expect(enabled).toEqual([userIdOf('X-1')]);
    expect(await userActive('X-1')).toBe(true);
    expect((await request('X-1')).status).toBe(200);
  });

  it('allows a user in a tenant with no employee master and refuses a code Workforce does not know', async () => {
    expect((await request('DEV-1', away().id)).status).toBe(200);

    await hire('104382');
    const unknown = await request('NOT-AN-EMPLOYEE');
    expect(unknown.status).toBe(403);
    await expect(unknown.json()).resolves.toMatchObject({ code: 'AUTH-010' });
    expect((await request('104382')).status).toBe(200);
  });

  it('is built into the API', async () => {
    // Never started, so no worker runs.
    const host = await NestFactory.create(
      AppModule.register(
        { ...env, BACKGROUND_WORKERS: 'on' },
        {
          access: { verifier, resolver, identity },
          employmentExit: { tenants: () => Promise.resolve([home().id]) },
        },
      ),
      { logger: false },
    );

    expect(host.get(EMPLOYMENT_EXIT_CONSUMER)).toBeInstanceOf(EmploymentExitConsumer);
    await host.close();
  });

  it('stops with the API after the event in flight, leaving the rest for the next start', async () => {
    for (const code of ['501', '502']) {
      const employee = await hire(code);
      await request(code);
      await changeStatus(employee, 'inactive');
    }
    let release: () => void = () => undefined;
    iamGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const waiting = new Promise<void>((resolve) => {
      onIamWait = resolve;
    });
    // A long interval: only the pass that runs at start-up happens during the test.
    const running = await NestFactory.create(
      AppModule.register(
        { ...env, BACKGROUND_WORKERS: 'on' },
        {
          access: { verifier, resolver, identity },
          employmentExit: { tenants: () => Promise.resolve([home().id]), intervalMs: 3_600_000 },
        },
      ),
      { logger: false },
    );
    await running.init();
    await waiting;

    let closed = false;
    const closing = running.close().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(closed).toBe(false);

    iamGate = null;
    release();
    await closing;

    expect(closed).toBe(true);
    expect(disabled).toHaveLength(1);
    expect(await unprocessedEvents()).toBe(1);
  });
});
