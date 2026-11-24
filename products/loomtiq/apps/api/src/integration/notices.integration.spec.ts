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
import { noticeDataSchema, noticeListSchema } from '@loomtiq/contracts';
import { createEmployee, permissions as workforcePermissions, type WorkforceWriteDeps } from '@loomtiq/workforce';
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

/** The notice routes over HTTP, on the real IAM store in a database of its own. */
describe('sign-in notice routes', () => {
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
    // The tenant's organisation, which IAM's notice rows belong to.
    await resetOrganisation(iamUrl, home().id);
  });

  afterAll(async () => {
    await app.close();
    await closeIam();
    await dropScratchDatabase(database.adminUrl, iamName);
  });

  const FROM = '2026-11-22T00:00:00.000Z';
  const TO = '2026-11-23T00:00:00.000Z';
  const body = { text: 'Maintenance tonight', validFrom: FROM, validTo: TO, application: null };

  it('refuses a caller who is not signed in', async () => {
    expect((await call('GET', '/v1/access/notices', null)).status).toBe(401);
    expect((await call('POST', '/v1/access/notices', null, body)).status).toBe(401);
    expect((await call('PATCH', '/v1/access/notices/x', null, body)).status).toBe(401);
  });

  it('creates, lists by state, edits, ends and conflicts on the real IAM store', async () => {
    const bearer = await makeAdmin();
    const now = Date.now();
    const iso = (offsetHours: number) => new Date(now + offsetHours * 3_600_000).toISOString();

    const current = await call('POST', '/v1/access/notices', bearer, {
      text: '<b>Current</b>',
      validFrom: iso(-1),
      validTo: null,
      application: 'web',
    });
    expect(current.status).toBe(200);
    const created = noticeDataSchema.parse(current.body.data);
    expect(created).toMatchObject({ text: '<b>Current</b>', version: 1, application: 'web' });
    await call('POST', '/v1/access/notices', bearer, {
      text: 'Scheduled',
      validFrom: iso(2),
      validTo: iso(3),
      application: null,
    });
    await call('POST', '/v1/access/notices', bearer, {
      text: 'Past',
      validFrom: iso(-3),
      validTo: iso(-2),
      application: 'mobile',
    });

    const names = async (state?: string) => {
      const listed = await call(
        'GET',
        state === undefined ? '/v1/access/notices' : `/v1/access/notices?state=${state}`,
        bearer,
      );
      expect(listed.status).toBe(200);
      return noticeListSchema.parse(listed.body.data).map((item) => item.text);
    };
    expect(await names()).toEqual(['<b>Current</b>']);
    expect(await names('current')).toEqual(['<b>Current</b>']);
    expect(await names('scheduled')).toEqual(['Scheduled']);
    expect(await names('past')).toEqual(['Past']);
    expect(await names('all')).toHaveLength(3);
    expect((await call('GET', '/v1/access/notices?state=soon', bearer)).status).toBe(400);

    const edited = await call('PATCH', `/v1/access/notices/${created.id}`, bearer, {
      text: 'Current, reworded',
      validFrom: created.validFrom,
      validTo: iso(5),
      application: null,
      version: 1,
    });
    expect(edited.status).toBe(200);
    expect(noticeDataSchema.parse(edited.body.data)).toMatchObject({
      text: 'Current, reworded',
      application: null,
      version: 2,
    });

    // Ending a notice sets validTo; it moves to the past.
    const ended = await call('PATCH', `/v1/access/notices/${created.id}`, bearer, {
      text: 'Current, reworded',
      validFrom: created.validFrom,
      validTo: iso(-0.5),
      application: null,
      version: 2,
    });
    expect(ended.status).toBe(200);
    expect(await names('past')).toContain('Current, reworded');
    expect(await names('current')).toEqual([]);

    const stale = await call('PATCH', `/v1/access/notices/${created.id}`, bearer, {
      ...body,
      version: 1,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 3, changedBy: { type: 'user', displayName: ADMIN } },
    });
  });

  it('refuses invalid input, an unknown notice and a bad id', async () => {
    const bearer = await makeAdmin();
    const refused = async (patch: Record<string, unknown>, field: string) => {
      const reply = await call('POST', '/v1/access/notices', bearer, { ...body, ...patch });
      expect(reply.status).toBe(400);
      expect(reply.body).toMatchObject({ code: 'WRITE-001', fields: [{ field }] });
    };
    await refused({ text: '' }, 'text');
    await refused({ text: 'x'.repeat(501) }, 'text');
    await refused({ validTo: FROM }, 'validTo');
    await refused({ application: 'kiosk' }, 'application');

    const missing = await call('PATCH', `/v1/access/notices/${uuidv7()}`, bearer, {
      ...body,
      version: 1,
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ code: 'WRITE-002' });
    const malformed = await call('PATCH', '/v1/access/notices/not-an-id', bearer, {
      ...body,
      version: 1,
    });
    expect(malformed.status).toBe(404);
  });
});
