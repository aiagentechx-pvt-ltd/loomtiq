import 'reflect-metadata';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { createAccessTokenVerifier, permissionKey } from '@loomtiq/auth';
import { BRANCH_HEADER } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import type { IdentityDirectory } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import { loadEnv } from '../env';
import { seedDemo } from '../demo/seed';
import { registeredPermissions } from '../permissions';
import { DEFAULT_APPAREL_PACK_ROOT } from '../modules/pack-source';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

const notUsed = () => Promise.reject(new Error('not used'));
const identity: IdentityDirectory = {
  createLogin: notUsed,
  issueTemporaryPassword: notUsed,
  updateLogin: () => Promise.resolve(),
  discardLogin: () => Promise.resolve(),
  revokeSessions: () => Promise.resolve(),
  disableLogin: () => Promise.resolve(),
  enableLogin: () => Promise.resolve(),
  findLoginUserId: () => Promise.resolve(null),
  readPolicy: notUsed,
  savePolicy: notUsed,
  listNotices: notUsed,
  readNotice: notUsed,
  createNotice: notUsed,
  saveNotice: notUsed,
  changePassword: notUsed,
  takeSignInEvents: () => Promise.resolve([]),
  acknowledgeSignInEvents: () => Promise.resolve(),
  readPasswordChangedAt: () => Promise.resolve(null),
  countOtherSessions: () => Promise.resolve(0),
  endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
  endSignIns: () => Promise.resolve(),
  checkUnlockPassword: notUsed,
};

describe('MRI-T19 allocation host wiring', () => {
  let issuer: TestIssuer;
  const apps: INestApplication[] = [];
  const packRoots: string[] = [];

  async function adminQuery(statement: string, params: unknown[]): Promise<void> {
    const connection = new Client({ connectionString: database.adminUrl });
    await connection.connect();
    try {
      await connection.query(statement, params);
    } finally {
      await connection.end();
    }
  }

  async function makeOwner(): Promise<{ id: string; tenantId: string }> {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('MRI-T19 needs a fixture tenant');
    }
    const id = uuidv7();
    const roleId = uuidv7();
    await adminQuery(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, 'OWN-1', 'own-1', 'Owner', $1, $1)`,
      [id, tenant.id],
    );
    await adminQuery(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, 'owner', 'Owner', $3, $3)`,
      [roleId, tenant.id, id],
    );
    for (const key of registeredPermissions.map(permissionKey)) {
      await adminQuery(
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await adminQuery(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, created_by, updated_by)
       values ($1, $2, $3, $4, 'corporate', $3, $3)`,
      [uuidv7(), tenant.id, id, roleId],
    );
    return { id, tenantId: tenant.id };
  }

  /** The API over the test database, on the apparel pack or on a copy without its policy file. */
  async function startApi(withoutPolicyFile: boolean): Promise<string> {
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const loaded = loadEnv({
      DATABASE_URL: database.appUrl,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      AUTH_WEB_ORIGIN: webOrigin,
      AUTH_SESSION_KEY: Buffer.from('local-only-session-key-32-bytes!').toString('base64'),
    });
    const env = { ...loaded, iamIssuer: issuer.issuer };
    let apparelPackRoot: string | undefined;
    if (withoutPolicyFile) {
      apparelPackRoot = mkdtempSync(join(tmpdir(), 'allocation-host-pack-'));
      packRoots.push(apparelPackRoot);
      cpSync(DEFAULT_APPAREL_PACK_ROOT, apparelPackRoot, { recursive: true });
      rmSync(join(apparelPackRoot, 'inventory', 'allocation-policy.json'));
    }
    const app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: orgScopeResolver(database.app), identity },
        ...(apparelPackRoot ? { apparelPackRoot } : {}),
      }),
      { logger: false },
    );
    apps.push(app);
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The api did not bind a TCP port.');
    }
    return `http://127.0.0.1:${address.port}`;
  }

  async function seededOwnerToken(): Promise<{ token: string; branchId: string }> {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const token = await issuer.issueAccessToken({
      id: owner.id,
      tenantId: owner.tenantId,
      loginId: 'OWN-1',
    });
    return { token, branchId: seeded.branchId };
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
  });

  beforeEach(async () => {
    await database.reset();
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  it('MRI-T19 TC2 an allocate over a pack without the policy file is refused as no_allocation_policy', async () => {
    const baseUrl = await startApi(true);
    const { token, branchId } = await seededOwnerToken();
    const response = await fetch(`${baseUrl}/v1/inventory/allocations`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        [BRANCH_HEADER]: branchId,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        commandId: uuidv7(),
        businessDate: new Date().toISOString().slice(0, 10),
        requestLineIds: [uuidv7()],
      }),
    });
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe('no_allocation_policy');
  });

  it("MRI-T19 TC4 the allocation board summary is dated by today's UTC date", async () => {
    const baseUrl = await startApi(false);
    const { token, branchId } = await seededOwnerToken();
    const before = new Date().toISOString().slice(0, 10);
    const response = await fetch(`${baseUrl}/v1/inventory/allocation-board/summary`, {
      headers: { authorization: `Bearer ${token}`, [BRANCH_HEADER]: branchId },
    });
    const after = new Date().toISOString().slice(0, 10);
    const body = (await response.json()) as Record<string, { businessDate: string } | undefined>;
    expect(response.status).toBe(200);
    expect([before, after]).toContain(body['data']?.businessDate);
  });
});
