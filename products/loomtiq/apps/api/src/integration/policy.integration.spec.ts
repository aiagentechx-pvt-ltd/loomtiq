import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import {
  createAccessTokenVerifier,
  PermissionCatalogue,
  permissionKey,
  type AccessTokenVerifier,
} from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import { permissions as accessPermissions } from '@loomtiq/access';
import { applicationListSchema, policyViewSchema } from '@loomtiq/contracts';
import {
  createEmployee,
  permissions as workforcePermissions,
  type WorkforceWriteDeps,
} from '@loomtiq/workforce';
import { permissions as masterDataPermissions } from '@loomtiq/master-data';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';
import { openIamDirectory } from '../identity/iam-directory';
import {
  createScratchDatabase,
  dropScratchDatabase,
  migrateScratchIam,
  resetOrganisation,
  scratchUrl,
} from './policy-iam.sql-escape';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const ADMIN = 'ADM-1';

interface Reply {
  status: number;
  body: Record<string, unknown> & { data?: unknown };
}

/** The policy routes over HTTP, on the real IAM store in a database of its own. */
describe('sign-in and session policy routes', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let iamName: string;
  let iamUrl: string;
  let closeIam: () => Promise<void> = () => Promise.resolve();
  const catalogue = new PermissionCatalogue();
  catalogue.register([...workforcePermissions, ...accessPermissions, ...masterDataPermissions]);

  function home(): SeededTenant {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('the fixture needs a tenant');
    }
    return tenant;
  }

  async function call(
    method: string,
    path: string,
    bearer: string | null,
    body?: unknown,
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as Reply['body']) : {} };
  }

  /** The first user of a development tenant is made its owner, with every grantable key. */
  async function makeAdmin(): Promise<string> {
    const tenant = home();
    const company = tenant.companies[0];
    const branch = tenant.branches.find((item) => item.companyId === company?.id);
    const head = tenant.users.corporate;
    if (!company || !branch) {
      throw new Error('the fixture needs a company with a branch');
    }
    const workforce: WorkforceWriteDeps = {
      db: database.app,
      auth: { tenantId: head.tenantId, userId: head.id, assignment: head.assignment },
      resolver: orgScopeResolver(database.app),
      catalogue,
      granted: new Set(workforcePermissions.map(permissionKey)),
      actor: { type: 'user', id: head.id, label: head.email },
    };
    await createEmployee(workforce, {
      code: ADMIN,
      fullName: 'Administrator',
      designation: 'Administrator',
      dateOfJoining: '2024-04-01',
      workEmail: 'admin@example.com',
      mobile: '+91 98765 43210',
      companyId: company.id,
      homeBranchId: branch.id,
    });
    const bearer = await issuer.issueAccessToken({
      id: uuidv7(),
      tenantId: tenant.id,
      loginId: ADMIN,
    });
    expect((await call('GET', '/auth/menu', bearer)).status).toBe(200);
    return bearer;
  }

  beforeAll(async () => {
    iamName = `iam_policy_${randomBytes(4).toString('hex')}`;
    await createScratchDatabase(database.adminUrl, iamName);
    iamUrl = scratchUrl(database.adminUrl, iamName);
    await migrateScratchIam(iamUrl);

    issuer = await createTestIssuer();
    const verifier: AccessTokenVerifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const env: AppEnv = {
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
      IAM_DATABASE_URL: iamUrl,
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    };
    const opened = openIamDirectory(env);
    closeIam = () => opened.pool.end();
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: orgScopeResolver(database.app), identity: opened.directory },
        employmentExit: { tenants: () => Promise.resolve([home().id]), intervalMs: 0 },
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
    // The tenant's organisation, which IAM's policy rows belong to.
    await resetOrganisation(iamUrl, home().id);
  });

  afterAll(async () => {
    await app.close();
    await closeIam();
    await dropScratchDatabase(database.adminUrl, iamName);
  });

  it('refuses a caller who is not signed in', async () => {
    expect((await call('GET', '/v1/access/policy', null)).status).toBe(401);
    expect((await call('PATCH', '/v1/access/policy', null, {})).status).toBe(401);
    expect((await call('GET', '/v1/access/applications', null)).status).toBe(401);
  });

  it('lists the applications for a signed-in user', async () => {
    const bearer = await makeAdmin();
    const listed = await call('GET', '/v1/access/applications', bearer);
    expect(listed.status).toBe(200);
    expect(applicationListSchema.parse(listed.body.data).map((item) => item.id)).toEqual([
      'web',
      'mobile',
    ]);
  });

  it('reads, sets, layers and removes policy values on the real IAM store', async () => {
    const bearer = await makeAdmin();
    const first = await call('GET', '/v1/access/policy', bearer);
    expect(first.status).toBe(200);
    const initial = policyViewSchema.parse(first.body.data);
    expect(initial).toMatchObject({ application: null, version: 0 });
    expect(initial.values.idleMinutes).toEqual({ value: 5, source: 'default' });
    expect(initial.values['password.minLength']).toEqual({ value: 8, source: 'default' });

    const customer = await call('PATCH', '/v1/access/policy', bearer, {
      application: null,
      values: { idleMinutes: 15, password: { minLength: 12 }, floor: { recentCount: 2 } },
      version: 0,
    });
    expect(customer.status).toBe(200);
    expect(policyViewSchema.parse(customer.body.data).version).toBe(1);

    const mobile = await call('PATCH', '/v1/access/policy', bearer, {
      application: 'mobile',
      values: { floor: { recentCount: 4 } },
      version: 0,
    });
    expect(mobile.status).toBe(200);
    const mobileView = policyViewSchema.parse(
      (await call('GET', '/v1/access/policy?application=mobile', bearer)).body.data,
    );
    expect(mobileView.values['floor.recentCount']).toEqual({ value: 4, source: 'application' });
    expect(mobileView.values['password.minLength']).toEqual({ value: 12, source: 'customer' });
    expect(mobileView.values.warnSeconds).toEqual({ value: 60, source: 'default' });

    const removed = await call('PATCH', '/v1/access/policy', bearer, {
      application: 'mobile',
      values: { floor: { recentCount: null } },
      version: 1,
    });
    expect(removed.status).toBe(200);
    const after = policyViewSchema.parse(
      (await call('GET', '/v1/access/policy?application=mobile', bearer)).body.data,
    );
    expect(after.version).toBe(2);
    expect(after.values['floor.recentCount']).toEqual({ value: 2, source: 'customer' });
  });

  it('#659 TC5 refuses a value that nothing reads at an application level, and saves nothing', async () => {
    const bearer = await makeAdmin();
    const refused = await call('PATCH', '/v1/access/policy', bearer, {
      application: 'web',
      values: { idleMinutes: 20 },
      version: 0,
    });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'values.idleMinutes', message: expect.any(String) }],
    });
    const web = policyViewSchema.parse(
      (await call('GET', '/v1/access/policy?application=web', bearer)).body.data,
    );
    expect(web.version).toBe(0);
    expect(web.values.idleMinutes).toEqual({ value: 5, source: 'default' });
  });

  it('refuses values out of range, a stale version, and an unknown application', async () => {
    const bearer = await makeAdmin();
    const bad = await call('PATCH', '/v1/access/policy', bearer, {
      application: null,
      values: { idleMinutes: 0, absoluteHours: 25, password: { minLength: 65 } },
      version: 0,
    });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'values.idleMinutes' },
        { field: 'values.absoluteHours' },
        { field: 'values.password.minLength' },
      ],
    });

    const ok = await call('PATCH', '/v1/access/policy', bearer, {
      application: null,
      values: { idleMinutes: 10 },
      version: 0,
    });
    expect(ok.status).toBe(200);
    const stale = await call('PATCH', '/v1/access/policy', bearer, {
      application: null,
      values: { idleMinutes: 20 },
      version: 0,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'WRITE-003', conflict: { version: 1 } });

    expect((await call('GET', '/v1/access/policy?application=kiosk', bearer)).status).toBe(400);
  });
});
