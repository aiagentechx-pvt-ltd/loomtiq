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
import { uuidv7 } from '@loomtiq/db';
import { applyEntitlement } from '@loomtiq/entitlements';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import type { ScopeResolver } from '@loomtiq/tenancy';
import {
  IdentityDirectoryError,
  permissions as accessPermissions,
  type IdentityDirectory,
} from '@loomtiq/access';
import {
  accessRequestListQuerySchema,
  accessRequestSchema,
  fulfilAccessRequestResultSchema,
  userDataSchema,
} from '@loomtiq/contracts';
import {
  cancelAccessRequest,
  createEmployee,
  permissions as workforcePermissions,
  requestAccess,
  setEmployeeStatus,
  type WorkforceWriteDeps,
} from '@loomtiq/workforce';
import { permissions as masterDataPermissions } from '@loomtiq/master-data';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule, EMPLOYMENT_EXIT_CONSUMER } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import { PRODUCT_KEY } from '../plan-resources';
import { PLAN_BACKFILL_ACTOR_ID, planBackfillCommand } from '../system/backfill-plan-allocations';
import { runTenantCommand } from '../system/tenant-command';
import type { SystemEnv } from '../system/system-caller';
import type { AppEnv } from '../env';
import { ACCESS_REQUEST_ACTOR_ID, accessRequestMarker } from '../system/access-request-marker';
import type { EmploymentExitConsumer } from '../system/employment-exit-consumer';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const ADMIN = 'ADM-1';

interface Reply {
  status: number;
  headers: Headers;
  body: Record<string, unknown> & { data?: unknown };
}

describe('giving access from the employee record', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let resolver: ScopeResolver;
  let verifier: AccessTokenVerifier;
  let env: AppEnv;
  /** Marks that fail before one succeeds. */
  let failMarks = 0;
  let markCalls = 0;
  let iamFailure: Error | null = null;
  /** Runs inside IAM login creation, after the early checks and before the write. */
  let beforeLogin: (() => Promise<void>) | null = null;
  const reports: string[] = [];
  const logins = new Map<string, { loginId: string; disabled: boolean }>();
  const discarded: string[] = [];
  const catalogue = new PermissionCatalogue();
  catalogue.register([...workforcePermissions, ...accessPermissions, ...masterDataPermissions]);

  const identity: IdentityDirectory = {
    createLogin: async (input) => {
      if (iamFailure) {
        throw iamFailure;
      }
      await beforeLogin?.();
      const userId = uuidv7();
      logins.set(userId, { loginId: input.loginId, disabled: false });
      return {
        userId,
        temporaryPassword: `TEMP-${userId.slice(-8)}`,
        expiresAt: new Date('2026-12-01T00:00:00Z'),
      };
    },
    issueTemporaryPassword: () => Promise.reject(new Error('not used')),
    updateLogin: () => Promise.resolve(),
    discardLogin: (userId) => {
      discarded.push(userId);
      logins.delete(userId);
      return Promise.resolve();
    },
    revokeSessions: () => Promise.resolve(),
    disableLogin: (userId) => {
      const login = logins.get(userId);
      if (login) {
        login.disabled = true;
      }
      return Promise.resolve();
    },
    enableLogin: (userId) => {
      const login = logins.get(userId);
      if (login) {
        login.disabled = false;
      }
      return Promise.resolve();
    },
    findLoginUserId: () => Promise.resolve(null),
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

  function place(tenant: SeededTenant) {
    const company = tenant.companies[0];
    const branch = tenant.branches.find((item) => item.companyId === company?.id);
    if (!company || !branch) {
      throw new Error('the fixture needs a company with a branch');
    }
    return { company, branch };
  }

  function workforceDeps(tenant: SeededTenant = home()): WorkforceWriteDeps {
    const head = tenant.users.corporate;
    return {
      db: database.app,
      auth: { tenantId: head.tenantId, userId: head.id, assignment: head.assignment },
      resolver,
      catalogue,
      granted: new Set(workforcePermissions.map(permissionKey)),
      actor: { type: 'user', id: head.id, label: head.email },
    };
  }

  async function hire(code: string, tenant: SeededTenant = home()): Promise<{ version: number }> {
    const { company, branch } = place(tenant);
    const created = await createEmployee(workforceDeps(tenant), {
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

  /** Hires an employee and has Workforce ask for access. Returns the request id. */
  async function requested(code: string, tenant: SeededTenant = home()): Promise<string> {
    await hire(code, tenant);
    const asked = await requestAccess(workforceDeps(tenant), code, {
      note: `Needs ERP for ${code}`,
    });
    const id = asked.data.accessRequest?.id;
    if (!id) {
      throw new Error('the request was not made');
    }
    return id;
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

  /** The user row exists after the first request, as it does for a person who signs in. */
  const userIds = new Map<string, string>();
  async function token(code: string, tenantId = home().id): Promise<string> {
    const key = `${tenantId}:${code}`;
    let id = userIds.get(key);
    if (!id) {
      const found = await sql<{ id: string }>(
        'select id from access.app_user where tenant_id = $1 and employee_code = $2',
        [tenantId, code],
      );
      id = found[0]?.id ?? uuidv7();
      userIds.set(key, id);
    }
    return issuer.issueAccessToken({ id, tenantId, loginId: code });
  }

  async function call(
    method: string,
    path: string,
    bearer: string,
    body?: unknown,
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${bearer}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      body: text ? (JSON.parse(text) as Reply['body']) : {},
    };
  }

  /**
   * The first user of a development tenant is made its owner on the first request, with every
   * grantable key. They need an employee record, because the tenant has employees. Signing in
   * takes a seat; unless a test is about seats at sign-in, the administrator's is given back so
   * the counts below are only of the people the test makes.
   */
  async function makeAdmin(options: { keepSeat?: boolean } = {}): Promise<string> {
    await hire(ADMIN);
    const bearer = await token(ADMIN);
    expect((await call('GET', '/auth/menu', bearer)).status).toBe(200);
    if (!options.keepSeat) {
      await sql(
        'update entitlement.allocation set released_at = now() where tenant_id = $1 and released_at is null',
        [home().id],
      );
    }
    return bearer;
  }

  async function makeRole(code: string, keys: readonly string[]): Promise<string> {
    const roleId = uuidv7();
    const actor = home().users.corporate.id;
    await sql(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, $3, $3, $4, $4)`,
      [roleId, home().id, code, actor],
    );
    for (const key of keys) {
      await sql(
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), home().id, roleId, key, actor],
      );
    }
    return roleId;
  }

  async function plan(
    limits: Record<string, number>,
    options: { features?: string[]; state?: 'active' | 'suspended' } = {},
  ): Promise<void> {
    await applyEntitlement(database.app, {
      tenantId: home().id,
      operator: { id: uuidv7(), label: 'platform ops' },
      plan: {
        product: PRODUCT_KEY,
        planCode: 'test',
        features: options.features ?? ['core', 'food-ops'],
        limits,
        validFrom: '2020-01-01',
        validTo: null,
        state: options.state ?? 'active',
      },
      today: '2026-11-22',
    });
  }

  async function openUnits(kind: string, tenantId = home().id): Promise<number> {
    const rows = await sql<{ n: string }>(
      `select count(*) as n from entitlement.allocation
        where tenant_id = $1 and kind = $2 and released_at is null`,
      [tenantId, kind],
    );
    return Number(rows[0]?.n);
  }

  async function requestState(id: string): Promise<string | undefined> {
    const rows = await sql<{ state: string }>(
      'select state from workforce.access_request where id = $1',
      [id],
    );
    return rows[0]?.state;
  }

  async function userCount(code: string): Promise<number> {
    const rows = await sql<{ n: string }>(
      'select count(*) as n from access.app_user where tenant_id = $1 and employee_code = $2',
      [home().id, code],
    );
    return Number(rows[0]?.n);
  }

  function fulfilBody(roleId: string, extra: Record<string, unknown> = {}) {
    return {
      userClass: 'CO',
      assignments: [{ level: 'corporate', roleId }],
      defaultBranchId: null,
      email: null,
      identityCheck: {
        checkedBy: 'Desk Dev',
        method: 'id-card-seen',
        checkedAt: new Date().toISOString(),
      },
      ...extra,
    };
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
    };
    app = await NestFactory.create(
      AppModule.register(env, {
        access: {
          verifier,
          resolver,
          identity,
          // The real mark, with failures put in front of it.
          accessRequestMarker: (systemEnv) => {
            const real = accessRequestMarker(systemEnv);
            return async (tenantId, requestId) => {
              markCalls += 1;
              if (failMarks > 0) {
                failMarks -= 1;
                throw new Error('Workforce is down');
              }
              await real(tenantId, requestId);
            };
          },
        },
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
    failMarks = 0;
    markCalls = 0;
    iamFailure = null;
    beforeLogin = null;
    reports.length = 0;
    logins.clear();
    discarded.length = 0;
    userIds.clear();
  });

  afterAll(async () => {
    await app.close();
  });

  it('turns an open request into a working login, counts the seat, and closes the request', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-100');
    await plan({ 'named-user': 5 });

    const listed = await call('GET', '/v1/access/access-requests?status=open', bearer);
    expect(listed.status).toBe(200);
    const items = (listed.body.data as unknown[]).map((item) => accessRequestSchema.parse(item));
    expect(items).toEqual([
      expect.objectContaining({
        id,
        status: 'open',
        note: 'Needs ERP for E-100',
        employee: expect.objectContaining({
          code: 'E-100',
          name: 'Employee E-100',
          designation: 'Plant manager',
          status: 'active',
        }),
      }),
    ]);

    const defaultBranchId = place(home()).branch.id;
    const fulfilled = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId, {
        userClass: 'BR',
        assignments: [{ level: 'branch', roleId, branchId: defaultBranchId }],
        defaultBranchId,
      }),
    );
    expect(fulfilled.status).toBe(200);
    expect(fulfilled.headers.get('cache-control')).toBe('no-store');
    const result = fulfilAccessRequestResultSchema.parse(fulfilled.body);
    expect(result.issued?.temporaryPassword).toMatch(/^TEMP-/);
    expect(result.data).toMatchObject({
      employeeCode: 'E-100',
      displayName: 'Employee E-100',
      userClass: 'BR',
      defaultBranchId,
      accessState: 'first-sign-in-pending',
      lastSignInAt: null,
      employee: { code: 'E-100', name: 'Employee E-100', status: 'active' },
    });
    expect(JSON.stringify(result.data)).not.toContain(result.issued?.temporaryPassword ?? '-');

    expect(await requestState(id)).toBe('fulfilled');
    expect(await openUnits('named-user')).toBe(1);
    expect(logins.get(result.data.id)).toMatchObject({ loginId: 'E-100' });

    // The login works: the new user signs in with a token for the IAM id and starts in the default branch.
    const worker = await issuer.issueAccessToken({
      id: result.data.id,
      tenantId: home().id,
      loginId: 'E-100',
    });
    const menu = await call('GET', '/auth/menu', worker);
    expect(menu.status).toBe(200);
    expect(menu.body).toMatchObject({ activeBranchId: defaultBranchId });

    const closed = await call('GET', '/v1/access/access-requests?status=fulfilled', bearer);
    expect((closed.body.data as { id: string }[]).map((item) => item.id)).toEqual([id]);
    const open = await call('GET', '/v1/access/access-requests', bearer);
    expect(open.body.data).toEqual([]);
    expect(accessRequestListQuerySchema.parse({}).status).toBe('open');
  });

  it('marks the Workforce request as the access-request system actor', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-101');
    await call('POST', `/v1/access/access-requests/${id}/fulfil`, bearer, fulfilBody(roleId));

    const rows = await sql<{ actor_id: string; actor_label: string; field_name: string }>(
      `select actor_id, actor_label, field_name from audit.audit_entry
        where tenant_id = $1 and actor_type = 'system' and entity = 'access_request'`,
      [home().id],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.actor_id).toBe(ACCESS_REQUEST_ACTOR_ID);
      expect(row.actor_label).toBe('system: access request');
    }
  });

  it('refuses a full plan with ENT-001 naming the limit, and leaves nothing behind', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const first = await requested('E-1');
    const second = await requested('E-2');
    await plan({ 'named-user': 1 });

    const ok = await call(
      'POST',
      `/v1/access/access-requests/${first}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(ok.status).toBe(200);
    const loginsBefore = logins.size;

    const refused = await call(
      'POST',
      `/v1/access/access-requests/${second}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      code: 'ENT-001',
      kind: 'named-user',
      limit: 1,
      inUse: 1,
    });
    expect(String(refused.body.message)).toContain('allows 1 named-user');
    expect(logins.size).toBe(loginsBefore);
    expect(await userCount('E-2')).toBe(0);
    expect(await requestState(second)).toBe('open');
    expect(await openUnits('named-user')).toBe(1);
  });

  it('refuses a suspended plan with ENT-002', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-3');
    await plan({ 'named-user': 10 }, { state: 'suspended' });

    const refused = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'ENT-002', kind: 'named-user' });
    expect(await userCount('E-3')).toBe(0);
  });

  it('refuses an inactive employee with WRITE-001 on the employee field', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-4');
    const workforce = await sql<{ version: number }>(
      'select version from workforce.employee where tenant_id = $1 and code = $2',
      [home().id, 'E-4'],
    );
    await setEmployeeStatus(workforceDeps(), 'E-4', {
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      version: workforce[0]?.version ?? 1,
    });

    const refused = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'employee' })],
    });
    expect(logins.size).toBe(0);
    expect(await requestState(id)).toBe('open');
  });

  it('refuses a class that does not match the assignments', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-6');
    const refused = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId, { userClass: 'RO' }),
    );
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'assignments' })],
    });
    expect(logins.size).toBe(0);
  });

  it('refuses a default branch outside the user scope', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-7');
    const refused = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId, {
        userClass: 'BR',
        assignments: [{ level: 'branch', roleId, branchId: place(home()).branch.id }],
        defaultBranchId: uuidv7(),
      }),
    );
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({
      fields: [expect.objectContaining({ field: 'defaultBranchId' })],
    });
    expect(logins.size).toBe(0);
  });

  it('retries the Workforce mark, and keeps "user made, request open" when every try fails', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const retried = await requested('E-8');
    failMarks = 2;
    const ok = await call(
      'POST',
      `/v1/access/access-requests/${retried}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(ok.status).toBe(200);
    expect(markCalls).toBe(3);
    expect(await requestState(retried)).toBe('fulfilled');

    const stuck = await requested('E-9');
    markCalls = 0;
    failMarks = 3;
    const made = await call(
      'POST',
      `/v1/access/access-requests/${stuck}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    // The user exists and the administrator still gets the password.
    expect(made.status).toBe(200);
    expect(fulfilAccessRequestResultSchema.parse(made.body).issued).not.toBeNull();
    expect(markCalls).toBe(3);
    expect(await userCount('E-9')).toBe(1);
    expect(await requestState(stuck)).toBe('open');
    const loginsAfter = logins.size;

    // A retry finishes the mark, makes no second login and no second seat, and returns the user.
    const finished = await call(
      'POST',
      `/v1/access/access-requests/${stuck}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(finished.status).toBe(200);
    const body = fulfilAccessRequestResultSchema.parse(finished.body);
    expect(body.issued).toBeNull();
    expect(body.data.employeeCode).toBe('E-9');
    expect(await requestState(stuck)).toBe('fulfilled');
    expect(logins.size).toBe(loginsAfter);
    expect(await userCount('E-9')).toBe(1);

    // A request that is already fulfilled is not an error either.
    const again = await call(
      'POST',
      `/v1/access/access-requests/${stuck}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(again.status).toBe(200);
    expect(fulfilAccessRequestResultSchema.parse(again.body).data.id).toBe(body.data.id);
    expect(await openUnits('named-user')).toBe(2);
  });

  it('leaves no user and no seat when IAM fails', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-10');
    await plan({ 'named-user': 3 });
    iamFailure = new IdentityDirectoryError('employeeCode', 'This login ID is already in use.');

    const refused = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ code: 'WRITE-001' });
    expect(await userCount('E-10')).toBe(0);
    expect(await openUnits('named-user')).toBe(0);
    expect(await requestState(id)).toBe('open');

    iamFailure = new Error('IAM is down');
    const down = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(down.status).toBe(500);
    expect(await userCount('E-10')).toBe(0);
    expect(await openUnits('named-user')).toBe(0);
  });

  it('gives the last seat to one of two administrators and removes the other new login', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const first = await requested('E-20');
    const second = await requested('E-21');
    await plan({ 'named-user': 1 });
    const loginsBefore = logins.size;

    const replies = await Promise.all(
      [first, second].map((id) =>
        call('POST', `/v1/access/access-requests/${id}/fulfil`, bearer, fulfilBody(roleId)),
      ),
    );

    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    const refused = replies.find((reply) => reply.status === 409);
    expect(refused?.body).toMatchObject({ code: 'ENT-001', kind: 'named-user' });
    expect(await openUnits('named-user')).toBe(1);
    // Whichever way the race fell, only the winner keeps a login.
    expect(logins.size).toBe(loginsBefore + 1);
    const made = await sql<{ n: string }>(
      "select count(*) as n from access.app_user where employee_code in ('E-20', 'E-21')",
    );
    expect(Number(made[0]?.n)).toBe(1);
  });

  it('counts the seat on the admin create path too, and refuses past the limit', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    await hire('E-11');
    await hire('E-12');
    await plan({ 'named-user': 1 });
    const body = (code: string) => ({
      employeeCode: code,
      displayName: code,
      identityCheck: fulfilBody(roleId).identityCheck,
      assignments: [{ level: 'corporate', roleId }],
    });
    const made = await call('POST', '/v1/access/users', bearer, body('E-11'));
    expect(made.status).toBe(200);
    expect(await openUnits('named-user')).toBe(1);
    const refused = await call('POST', '/v1/access/users', bearer, body('E-12'));
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'ENT-001', kind: 'named-user', limit: 1 });
    expect(await userCount('E-12')).toBe(0);
  });

  it('releases the seat when an administrator deactivates, and takes it again on reactivation', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const one = await requested('E-13');
    const two = await requested('E-14');
    await plan({ 'named-user': 1 });

    const first = await call(
      'POST',
      `/v1/access/access-requests/${one}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    const user = fulfilAccessRequestResultSchema.parse(first.body).data;
    expect(await openUnits('named-user')).toBe(1);

    const off = await call('POST', `/v1/access/users/${user.id}/deactivate`, bearer, {
      version: user.version,
    });
    expect(off.status).toBe(200);
    expect(await openUnits('named-user')).toBe(0);

    // The freed seat goes to someone else, so the first user cannot come back.
    await call('POST', `/v1/access/access-requests/${two}/fulfil`, bearer, fulfilBody(roleId));
    expect(await openUnits('named-user')).toBe(1);
    const deactivated = userDataSchema.parse((off.body as { data: unknown }).data);
    const refused = await call('POST', `/v1/access/users/${user.id}/reactivate`, bearer, {
      version: deactivated.version,
    });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'ENT-001', kind: 'named-user' });
    const stillOff = await sql<{ active: boolean }>(
      'select active from access.app_user where id = $1',
      [user.id],
    );
    expect(stillOff[0]?.active).toBe(false);

    // Raise the limit and it comes back, with its seat counted again.
    await plan({ 'named-user': 2 });
    const back = await call('POST', `/v1/access/users/${user.id}/reactivate`, bearer, {
      version: deactivated.version,
    });
    expect(back.status).toBe(200);
    expect(await openUnits('named-user')).toBe(2);
  });

  it('releases the seat when Workforce makes the employee inactive and the exit consumer runs', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-15');
    await plan({ 'named-user': 5 });
    const made = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    const user = fulfilAccessRequestResultSchema.parse(made.body).data;
    expect(await openUnits('named-user')).toBe(1);

    const [row] = await sql<{ version: number }>(
      'select version from workforce.employee where tenant_id = $1 and code = $2',
      [home().id, 'E-15'],
    );
    await setEmployeeStatus(workforceDeps(), 'E-15', {
      status: 'inactive',
      reason: 'Left',
      effectiveOn: '2026-11-15',
      version: row?.version ?? 1,
    });
    // Before the consumer runs the user already reads as blocked.
    const before = await call('GET', `/v1/access/users/${user.id}`, bearer);
    expect(userDataSchema.parse(before.body.data).accessState).toBe('blocked-workforce-exit');

    // The consumer as the API builds it. This host is never started, so no worker runs.
    const consumerHost = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver, identity },
        employmentExit: { tenants: () => Promise.resolve([home().id]) },
      }),
      { logger: false },
    );
    await consumerHost.get<EmploymentExitConsumer>(EMPLOYMENT_EXIT_CONSUMER).runOnce();
    await consumerHost.close();
    expect(await openUnits('named-user')).toBe(0);
    const after = await call('GET', `/v1/access/users/${user.id}`, bearer);
    expect(userDataSchema.parse(after.body.data)).toMatchObject({
      active: false,
      accessState: 'blocked-workforce-exit',
    });
  });

  it('sets a default branch inside the user scope and refuses one outside it', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-16');
    const branchId = place(home()).branch.id;
    const made = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId, {
        userClass: 'BR',
        assignments: [{ level: 'branch', roleId, branchId }],
      }),
    );
    const user = fulfilAccessRequestResultSchema.parse(made.body).data;
    expect(user.defaultBranchId).toBeNull();

    const set = await call('PATCH', `/v1/access/users/${user.id}/default-branch`, bearer, {
      branchId,
      version: user.version,
    });
    expect(set.status).toBe(200);
    const updated = userDataSchema.parse(set.body.data);
    expect(updated.defaultBranchId).toBe(branchId);

    const outside = await call('PATCH', `/v1/access/users/${user.id}/default-branch`, bearer, {
      branchId: uuidv7(),
      version: updated.version,
    });
    expect(outside.status).toBe(400);
    expect(outside.body).toMatchObject({
      fields: [expect.objectContaining({ field: 'branchId' })],
    });

    const stale = await call('PATCH', `/v1/access/users/${user.id}/default-branch`, bearer, {
      branchId: null,
      version: user.version,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'WRITE-003' });
    const cleared = await call('PATCH', `/v1/access/users/${user.id}/default-branch`, bearer, {
      branchId: null,
      version: updated.version,
    });
    expect(userDataSchema.parse(cleared.body.data).defaultBranchId).toBeNull();
  });

  it('keeps one tenant requests and plan out of another', async () => {
    const bearer = await makeAdmin();
    await requested('OTHER-1', away());
    await requested('E-17');
    const listed = await call('GET', '/v1/access/access-requests?status=all', bearer);
    const codes = (listed.body.data as { employee: { code: string } }[]).map(
      (item) => item.employee.code,
    );
    expect(codes).toEqual(['E-17']);
    await plan({ 'named-user': 1 });
    expect(await openUnits('named-user', away().id)).toBe(0);
  });

  it('refuses a plan that filled since a user was made, on that user next edit', async () => {
    const bearer = await makeAdmin({ keepSeat: true });
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-30');
    const made = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    const user = fulfilAccessRequestResultSchema.parse(made.body).data;
    // A user made before seats existed holds none, and the plan is already full.
    await sql('update entitlement.allocation set released_at = now() where subject = $1', [
      user.id,
    ]);
    await plan({ 'named-user': 1 });
    expect(await openUnits('named-user')).toBe(1);

    const edit = await call('PATCH', `/v1/access/users/${user.id}`, bearer, {
      displayName: 'Renamed',
      email: null,
      version: user.version,
      assignments: [{ level: 'corporate', roleId }],
    });
    expect(edit.status).toBe(409);
    expect(edit.body).toMatchObject({ code: 'ENT-001', kind: 'named-user', limit: 1 });
    expect(await openUnits('named-user')).toBe(1);
  });

  it('takes a seat on an edit when the plan has room', async () => {
    const bearer = await makeAdmin({ keepSeat: true });
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-31');
    const made = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    const user = fulfilAccessRequestResultSchema.parse(made.body).data;
    await sql('update entitlement.allocation set released_at = now() where subject = $1', [
      user.id,
    ]);
    await plan({ 'named-user': 5 });
    const edit = await call('PATCH', `/v1/access/users/${user.id}`, bearer, {
      displayName: 'Renamed',
      email: null,
      version: user.version,
      assignments: [{ level: 'corporate', roleId }],
    });
    expect(edit.status).toBe(200);
    expect(await openUnits('named-user')).toBe(2);
  });

  it('does not let a replay of a request stand outside a full plan', async () => {
    const bearer = await makeAdmin({ keepSeat: true });
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-32');
    failMarks = 3;
    const made = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    const user = fulfilAccessRequestResultSchema.parse(made.body).data;
    expect(await requestState(id)).toBe('open');
    await sql('update entitlement.allocation set released_at = now() where subject = $1', [
      user.id,
    ]);
    await plan({ 'named-user': 1 });

    const replay = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(replay.status).toBe(409);
    expect(replay.body).toMatchObject({ code: 'ENT-001', kind: 'named-user' });
    // The request is not marked while the user stands outside the plan.
    expect(await requestState(id)).toBe('open');
  });

  it('refuses a replay for a user who is inactive, and leaves the Workforce request alone', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-33');
    failMarks = 3;
    const made = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    const user = fulfilAccessRequestResultSchema.parse(made.body).data;
    await call('POST', `/v1/access/users/${user.id}/deactivate`, bearer, { version: user.version });
    markCalls = 0;

    const replay = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(replay.status).toBe(400);
    expect(replay.body).toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'request' })],
    });
    expect(JSON.stringify(replay.body)).toContain('Reactivate the user instead');
    expect(markCalls).toBe(0);
    expect(await requestState(id)).toBe('open');
  });

  it('names a fulfilled request with no user as WRITE-001 on the request', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-34');
    await sql(
      "update workforce.access_request set state = 'fulfilled', closed_by = created_by, closed_at = now() where id = $1",
      [id],
    );
    const reply = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'request' })],
    });
  });

  it('refuses a request that Workforce cancels while the login is being made, and removes the login', async () => {
    const bearer = await makeAdmin();
    const roleId = await makeRole('clerk', ['workforce.employee.view']);
    const id = await requested('E-35');
    const [row] = await sql<{ version: number }>(
      'select version from workforce.access_request where id = $1',
      [id],
    );
    beforeLogin = async () => {
      await cancelAccessRequest(workforceDeps(), 'E-35', { version: row?.version ?? 1 });
    };
    const refused = await call(
      'POST',
      `/v1/access/access-requests/${id}/fulfil`,
      bearer,
      fulfilBody(roleId),
    );
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ fields: [expect.objectContaining({ field: 'request' })] });
    expect(await userCount('E-35')).toBe(0);
    expect(await openUnits('named-user')).toBe(0);
    expect(logins.size).toBe(0);
    expect(discarded).toHaveLength(1);
  });

  it('refuses and deactivates a first sign-in when the plan has no seat left', async () => {
    await makeAdmin({ keepSeat: true });
    await plan({ 'named-user': 1 });
    expect(await openUnits('named-user')).toBe(1);
    await hire('E-36');

    const refused = await call('GET', '/auth/menu', await token('E-36'));
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: 'AUTH-010' });
    const rows = await sql<{ active: boolean }>(
      'select active from access.app_user where tenant_id = $1 and employee_code = $2',
      [home().id, 'E-36'],
    );
    expect(rows[0]?.active).toBe(false);
    expect(await openUnits('named-user')).toBe(1);
    // Still refused on the next try.
    expect((await call('GET', '/auth/menu', await token('E-36'))).status).toBe(403);
  });

  it('counts a first sign-in on a plan with room', async () => {
    await makeAdmin({ keepSeat: true });
    await plan({ 'named-user': 5 });
    await hire('E-37');
    expect((await call('GET', '/auth/menu', await token('E-37'))).status).toBe(200);
    expect(await openUnits('named-user')).toBe(2);
  });

  describe('plan backfill command', () => {
    function backfillDeps() {
      const lines: string[] = [];
      return {
        lines,
        deps: {
          io: {
            isTTY: false,
            log: (line: string) => void lines.push(line),
            ask: () => Promise.resolve(''),
          },
          withDatabase: <T>(_url: string, run: (system: SystemEnv) => Promise<T>) =>
            run({ db: database.app, catalogue, resolver }),
          allTenants: () => Promise.resolve([home().id]),
        },
      };
    }
    const backfillEnv = { DATABASE_URL: 'postgresql://app:secret@db.example:5432/loomtiq' };

    it('counts users and branches that existed before plans, once, as the system actor', async () => {
      const bearer = await makeAdmin();
      const roleId = await makeRole('clerk', ['workforce.employee.view']);
      const id = await requested('E-40');
      await call('POST', `/v1/access/access-requests/${id}/fulfil`, bearer, fulfilBody(roleId));
      // Everything made so far is "from before plans": nothing is in the ledger.
      await sql(
        'update entitlement.allocation set released_at = now() where tenant_id = $1 and released_at is null',
        [home().id],
      );
      const counted = await sql<{ n: string }>(
        'select count(*) as n from org.branch where tenant_id = $1 and active',
        [home().id],
      );
      const branches = Number(counted[0]?.n);

      const first = backfillDeps();
      const [result] = await runTenantCommand(
        planBackfillCommand,
        { argv: ['--tenant', home().id, '--yes'], env: backfillEnv },
        first.deps,
      );
      expect(result).toEqual({
        users: { targets: 2, reserved: 2 },
        sites: { targets: branches, reserved: branches },
      });
      const printed = first.lines.join('\n');
      expect(printed).toContain('host db.example:5432, database loomtiq, user app:****');
      expect(printed).toContain(`2 active users, ${branches} active branches`);
      expect(await openUnits('named-user')).toBe(2);
      expect(await openUnits('site')).toBe(branches);

      const again = await runTenantCommand(
        planBackfillCommand,
        { argv: ['--tenant', home().id, '--yes'], env: backfillEnv },
        backfillDeps().deps,
      );
      expect(again[0]).toMatchObject({ users: { reserved: 0 }, sites: { reserved: 0 } });
      expect(await openUnits('named-user')).toBe(2);

      const audit = await sql<{ actor_id: string; actor_label: string }>(
        `select actor_id, actor_label from audit.audit_entry
          where tenant_id = $1 and entity = 'allocation_backfill'`,
        [home().id],
      );
      expect(audit.length).toBeGreaterThan(0);
      for (const row of audit) {
        expect(row.actor_id).toBe(PLAN_BACKFILL_ACTOR_ID);
        expect(row.actor_label).toBe('system: plan backfill');
      }
      expect(await openUnits('site', away().id)).toBe(0);
    });

    it('prints the target and counts and writes nothing without --yes', async () => {
      await makeAdmin();
      await sql(
        'update entitlement.allocation set released_at = now() where tenant_id = $1 and released_at is null',
        [home().id],
      );
      const run = backfillDeps();
      await expect(
        runTenantCommand(
          planBackfillCommand,
          { argv: ['--tenant', home().id], env: backfillEnv },
          run.deps,
        ),
      ).rejects.toThrow(/no terminal to confirm on/);
      expect(run.lines.join('\n')).toContain('Target:');
      expect(await openUnits('named-user')).toBe(0);
    });

    it('refuses the whole run on a plan that cannot hold what exists, and writes nothing', async () => {
      await makeAdmin();
      await sql(
        'update entitlement.allocation set released_at = now() where tenant_id = $1 and released_at is null',
        [home().id],
      );
      await plan({ site: 0 });
      await expect(
        runTenantCommand(
          planBackfillCommand,
          { argv: ['--tenant', home().id, '--yes'], env: backfillEnv },
          backfillDeps().deps,
        ),
      ).rejects.toMatchObject({ code: 'ENT-001' });
      expect(await openUnits('named-user')).toBe(0);
      expect(await openUnits('site')).toBe(0);
    });
  });

  describe('plan features (ADR-0020 layer 2)', () => {
    it('shows every module to a tenant on the default plan', async () => {
      const bearer = await makeAdmin();
      const menu = await call('GET', '/auth/menu', bearer);
      const modules = new Set((menu.body.menus as { module: string }[]).map((item) => item.module));
      expect(modules).toEqual(
        new Set([
          'access',
          'audit',
          'gate',
          'integration',
          'inventory',
          'labelling',
          'workforce',
          'master-data',
          'production',
          'purchasing',
          'quality',
          'shipping',
          'support',
        ]),
      );
      expect((await call('GET', '/v1/workforce/employees', bearer)).status).toBe(200);
    });

    it('hides a module outside the plan from the menu and refuses it at the guard', async () => {
      const bearer = await makeAdmin();
      // Core is missing: workforce and master-data go, administration stays so the plan can be fixed.
      // Operations modules stay: the plan still includes food-ops.
      await plan({}, { features: ['food-ops'] });

      const menu = await call('GET', '/auth/menu', bearer);
      expect(menu.status).toBe(200);
      const modules = new Set((menu.body.menus as { module: string }[]).map((item) => item.module));
      expect(modules).toEqual(
        new Set([
          'access',
          'gate',
          'integration',
          'inventory',
          'labelling',
          'purchasing',
          'quality',
          'shipping',
        ]),
      );

      const refused = await call('GET', '/v1/workforce/employees', bearer);
      expect(refused.status).toBe(403);
      expect(refused.body).toMatchObject({ code: 'ENT-003', kind: 'module', module: 'workforce' });
      const master = await call('GET', '/v1/master-data/organisation/branches', bearer);
      expect(master.status).toBe(403);
      expect(master.body).toMatchObject({ code: 'ENT-003', module: 'master-data' });

      expect((await call('GET', '/v1/access/plan', bearer)).status).toBe(200);
      expect((await call('GET', '/v1/access/users', bearer)).status).toBe(200);
    });

    it('keeps a module that the plan includes', async () => {
      const bearer = await makeAdmin();
      await plan({}, { features: ['core'] });
      expect((await call('GET', '/v1/workforce/employees', bearer)).status).toBe(200);
    });
  });

  describe('site limit', () => {
    function branchBody(code: string) {
      return {
        code,
        name: `Branch ${code}`,
        companyId: place(home()).company.id,
        address: 'Export Processing Zone',
        latitude: 7.17,
        longitude: 79.88,
        timeZone: 'Asia/Kolkata',
        registeredName: 'Demo Textiles (Pvt) Ltd',
        registrationNo: 'PV-100',
        taxNo: 'VAT-100',
        registeredAddress: '1 Harbour Road',
      };
    }

    it('applies on create, on reactivation, and frees a site when a branch is deactivated', async () => {
      const bearer = await makeAdmin();
      await plan({ site: 1 });
      const base = '/v1/master-data/organisation/branches';

      const first = await call('POST', base, bearer, branchBody('S-1'));
      expect(first.status).toBe(200);
      expect(await openUnits('site')).toBe(1);

      const second = await call('POST', base, bearer, branchBody('S-2'));
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ code: 'ENT-001', kind: 'site', limit: 1, inUse: 1 });

      const created = first.body.data as { version: number };
      const off = await call('POST', `${base}/S-1/status`, bearer, {
        active: false,
        version: created.version,
      });
      expect(off.status).toBe(200);
      expect(await openUnits('site')).toBe(0);

      const other = await call('POST', base, bearer, branchBody('S-3'));
      expect(other.status).toBe(200);
      expect(await openUnits('site')).toBe(1);

      const refused = await call('POST', `${base}/S-1/status`, bearer, {
        active: true,
        version: (off.body.data as { version: number }).version,
      });
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: 'ENT-001', kind: 'site' });
      const stillOff = await sql<{ active: boolean }>(
        'select active from org.branch where tenant_id = $1 and code = $2',
        [home().id, 'S-1'],
      );
      expect(stillOff[0]?.active).toBe(false);
    });
  });
});
