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
import { deviceDataSchema, issuedPinSchema, personFloorStateSchema } from '@loomtiq/contracts';
import { z } from 'zod';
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

const replyBody = z.record(z.string(), z.unknown());

interface Reply {
  status: number;
  body: Record<string, unknown>;
}

/** The floor device routes over HTTP, on the real IAM store in a database of its own. */
describe('API-A01 floor directory in the host', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let iamName: string;
  let iamUrl: string;
  const catalogue = new PermissionCatalogue();
  catalogue.register([...workforcePermissions, ...accessPermissions, ...masterDataPermissions]);

  function tenantAt(index: number): SeededTenant {
    const tenant = database.fixture.tenants[index];
    if (!tenant) {
      throw new Error(`the fixture needs tenant ${index}`);
    }
    return tenant;
  }

  function home(): SeededTenant {
    return tenantAt(0);
  }

  async function call(
    method: string,
    path: string,
    caller: { bearer: string | null; body?: unknown },
  ): Promise<Reply> {
    const { bearer, body } = caller;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? replyBody.parse(JSON.parse(text)) : {} };
  }

  /** The first user of a development tenant is made its owner, with every grantable key. */
  async function makeAdmin(tenant: SeededTenant): Promise<string> {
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
    expect((await call('GET', '/auth/menu', { bearer })).status).toBe(200);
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
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: orgScopeResolver(database.app) },
        employmentExit: {
          tenants: () => Promise.resolve(database.fixture.tenants.map((tenant) => tenant.id)),
          intervalMs: 0,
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
    // The tenant's organisation, which IAM's notice rows belong to.
    await resetOrganisation(iamUrl, home().id);
  });

  afterAll(async () => {
    await app.close();
    await dropScratchDatabase(database.adminUrl, iamName);
  });

  const DEVICES = '/v1/access/devices';

  /** A person made through the admin route, which creates the IAM login. Returns their user id. */
  async function makePerson(bearer: string, loginId: string): Promise<string> {
    const created = await call('POST', '/v1/access/users', {
      bearer,
      body: {
        employeeCode: loginId,
        displayName: loginId,
        identityCheck: {
          checkedBy: ADMIN,
          method: 'known-in-person',
          checkedAt: new Date(Date.now() - 60_000).toISOString(),
        },
        assignments: [],
      },
    });
    if (created.status !== 200) {
      throw new Error(`the person was not created: ${created.status}`);
    }
    return z.object({ id: z.uuid() }).parse(created.body['data']).id;
  }

  async function enrol(bearer: string, tenant: SeededTenant): Promise<Reply> {
    const branch = tenant.branches[0];
    if (!branch) {
      throw new Error('the fixture needs a branch');
    }
    const reply = await call('POST', DEVICES, {
      bearer,
      body: {
        commandId: uuidv7(),
        branchId: branch.id,
        locationLabel: 'Cutting 1',
      },
    });
    if (reply.status !== 200) {
      throw new Error(`enrolment was refused: ${reply.status}`);
    }
    return reply;
  }

  it('API-A01 TC1 lists the devices IAM holds for the signed-in tenant', async () => {
    const bearer = await makeAdmin(home());
    const enrolled = await enrol(bearer, home());
    const listed = await call('GET', DEVICES, { bearer });
    expect(listed.status).toBe(200);
    const devices = z.array(deviceDataSchema).parse(listed.body['data']);
    expect(devices.map((device) => device.id)).toEqual([
      deviceDataSchema.parse(enrolled.body['data']).id,
    ]);
    expect(devices[0]).toMatchObject({ state: 'active', locationLabel: 'Cutting 1' });
  });

  it("API-A01 TC3 never lists another tenant's devices", async () => {
    const homeAdmin = await makeAdmin(home());
    await enrol(homeAdmin, home());
    const otherAdmin = await makeAdmin(tenantAt(1));
    const listed = await call('GET', DEVICES, { bearer: otherAdmin });
    expect(listed.status).toBe(200);
    expect(z.array(deviceDataSchema).parse(listed.body['data'])).toEqual([]);
  });

  it('API-A01 refuses a caller who is not signed in', async () => {
    expect((await call('GET', DEVICES, { bearer: null })).status).toBe(401);
  });

  it('API-A01 TC1 issues a temporary PIN for a person IAM holds', async () => {
    const bearer = await makeAdmin(home());
    const userId = await makePerson(bearer, 'OP-1');
    const issued = await call('POST', '/v1/access/pins/issue', {
      bearer,
      body: { commandId: uuidv7(), userId, identityCheck: { method: 'known-in-person' } },
    });
    expect(issued.status).toBe(200);
    issuedPinSchema.parse(issued.body['data']);
    const state = await call('GET', `/v1/access/people/${userId}/floor`, { bearer });
    expect(personFloorStateSchema.parse(state.body['data']).pin).toBe('must-change');
  });

  it('API-A01 TC1 revoking a device with an old version answers WRITE-003', async () => {
    const bearer = await makeAdmin(home());
    const enrolled = deviceDataSchema.parse((await enrol(bearer, home())).body['data']);
    const revoked = await call('POST', `${DEVICES}/${enrolled.id}/revoke`, {
      bearer,
      body: { commandId: uuidv7(), version: enrolled.version + 1 },
    });
    expect(revoked.status).toBe(409);
    expect(revoked.body['code']).toBe('WRITE-003');
  });

  it('API-A01 TC1 revoking a device IAM does not know answers WRITE-002', async () => {
    const bearer = await makeAdmin(home());
    const revoked = await call('POST', `${DEVICES}/${uuidv7()}/revoke`, {
      bearer,
      body: { commandId: uuidv7(), version: 1 },
    });
    expect(revoked.status).toBe(404);
    expect(revoked.body['code']).toBe('WRITE-002');
  });

  it('API-A01 TC1 a badge issued and then revoked is no longer held', async () => {
    const bearer = await makeAdmin(home());
    const userId = await makePerson(bearer, 'OP-2');
    const floorState = async () => {
      const state = await call('GET', `/v1/access/people/${userId}/floor`, { bearer });
      expect(state.status).toBe(200);
      return personFloorStateSchema.parse(state.body['data']);
    };
    const issued = await call('POST', '/v1/access/badges', {
      bearer,
      body: { commandId: uuidv7(), userId },
    });
    expect(issued.status).toBe(200);
    expect((await floorState()).badge).not.toBeNull();
    const revoked = await call('POST', '/v1/access/badges/revoke', {
      bearer,
      body: { commandId: uuidv7(), userId },
    });
    expect(revoked.status).toBe(200);
    expect((await floorState()).badge).toBeNull();
  });
});
