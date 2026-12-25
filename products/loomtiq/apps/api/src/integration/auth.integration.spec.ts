import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { integer, pgSchema, timestamp, uuid } from 'drizzle-orm/pg-core';
import { createLocalJWKSet } from 'jose';
import { uuidv7 } from '@loomtiq/db';
import {
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  type OidcEndpoints,
  type TokenSet,
} from '@loomtiq/auth';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { IdentityDirectory } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const redirectUri = `${webOrigin}/auth/callback`;
const postLogoutRedirectUri = `${webOrigin}/`;
const database = useTestDatabase();

/** Columns the sign-in test moves so the next request refreshes. The table stays in access. */
const sessionExpiry = pgSchema('access').table('browser_session', {
  id: uuid('id').primaryKey(),
  accessExpiresAt: timestamp('access_expires_at', { withTimezone: true, mode: 'date' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull(),
  version: integer('version').notNull(),
});

let issuer: TestIssuer | undefined;

describe('api sign-in and permission guard', () => {
  let app: INestApplication;
  let baseUrl: string;
  const refreshCalls: string[] = [];
  let pending: { nonce: string } | null = null;
  const cookieTenant = uuidv7();
  const cookieUser = uuidv7();
  let resolver: ScopeResolver;

  beforeAll(async () => {
    resolver = orgScopeResolver(database.app);
    issuer = await createTestIssuer();
    const testIssuer = issuer;
    const verifier = createAccessTokenVerifier({
      issuer: testIssuer.issuer,
      accessAudience: testIssuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(testIssuer.jwks()),
    });
    const endpoints = endpointsFor(testIssuer.issuer);
    const env: AppEnv = {
      NODE_ENV: 'development',
      PORT: 0,
      DATABASE_URL: database.appUrl,
      IAM_BASE_URL: new URL(testIssuer.issuer).origin,
      iamIssuer: testIssuer.issuer,
      IAM_API_AUDIENCE: testIssuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: redirectUri,
      AUTH_POST_LOGOUT_REDIRECT_URI: postLogoutRedirectUri,
      AUTH_WEB_ORIGIN: webOrigin,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    };
    const identity: IdentityDirectory = {
      createLogin: () =>
        Promise.resolve({
          userId: uuidv7(),
          temporaryPassword: 'ABCD-EFGH-JKLM',
          expiresAt: new Date(Date.now() + 86_400_000),
        }),
      issueTemporaryPassword: () =>
        Promise.resolve({
          temporaryPassword: 'ABCD-EFGH-JKLM',
          expiresAt: new Date(Date.now() + 86_400_000),
        }),
      updateLogin: () => Promise.resolve(),
      discardLogin: () => Promise.resolve(),
      revokeSessions: () => Promise.resolve(),
      disableLogin: () => Promise.resolve(),
      enableLogin: () => Promise.resolve(),
      findLoginUserId: () => Promise.resolve(null),
      // Sessions read their idle and lifetime values here: nothing set means the defaults.
      readPolicy: () =>
        Promise.resolve({
          id: uuidv7(),
          version: 1,
          updatedAt: new Date(),
          updatedBy: 'test',
          overrides: {},
          values: {},
        }),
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
    const oidc = {
      async authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }) {
        pending = input;
        return authorizeUrl(endpoints, {
          clientId,
          redirectUri,
          audience: testIssuer.audience,
          state: input.state,
          nonce: input.nonce,
          codeChallenge: input.codeChallenge,
        });
      },
      async exchangeCode(): Promise<TokenSet> {
        if (!pending) {
          throw new Error('The sign-in attempt has no nonce.');
        }
        return {
          accessToken: await signAccess({ subject: cookieUser, tenantId: cookieTenant }),
          refreshToken: 'original-refresh-token-plaintext-131',
          idToken: await signId(pending.nonce, cookieUser),
          expiresIn: 30,
        };
      },
      async refresh(refreshToken: string): Promise<TokenSet> {
        refreshCalls.push(refreshToken);
        return {
          accessToken: await signAccess({ subject: cookieUser, tenantId: cookieTenant }),
          refreshToken: 'rotated-refresh-token-plaintext-131',
          idToken: null,
          expiresIn: 600,
        };
      },
      async endSessionUrl(idToken: string) {
        return endSessionUrl(endpoints, { clientId, postLogoutRedirectUri, idToken });
      },
    };
    app = await NestFactory.create(
      AppModule.register(env, { access: { verifier, oidc, resolver, identity } }),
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
    refreshCalls.length = 0;
    await database.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('signs in, refreshes a short-lived access token, and signs out', async () => {
    const login = await fetch(`${baseUrl}/auth/login`, { redirect: 'manual' });
    expect(login.status).toBe(302);
    const location = login.headers.get('location') ?? '';
    const authorize = new URL(location);
    expect(authorize.searchParams.get('resource')).toBe(currentIssuer().audience);
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    const oidcCookie = cookiePair(login.headers.getSetCookie(), 'loomtiq_oidc');
    const callback = await fetch(
      `${baseUrl}/auth/callback?code=ok&state=${encodeURIComponent(authorize.searchParams.get('state') ?? '')}`,
      { redirect: 'manual', headers: { cookie: oidcCookie ?? '' } },
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(webOrigin);
    await expireBrowserSession(cookieTenant, cookieUser, resolver);
    const sessionCookie = cookiePair(callback.headers.getSetCookie(), 'lq_session');
    const menu = await fetch(`${baseUrl}/auth/menu`, { headers: { cookie: sessionCookie ?? '' } });
    expect(menu.status).toBe(200);
    const body = (await menu.json()) as {
      user: { tenantId: string };
      activeBranchId: string | null;
      scoringMethods: string[];
    };
    expect(body.scoringMethods).toEqual(['four_point']);
    expect(body.user.tenantId).toBe(cookieTenant);
    expect(body.activeBranchId).toBeNull();
    expect(refreshCalls).toEqual(['original-refresh-token-plaintext-131']);
    const getLogout = await fetch(`${baseUrl}/auth/logout`, {
      redirect: 'manual',
      headers: { cookie: sessionCookie ?? '' },
    });
    expect(getLogout.status).toBe(404);
    const logout = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: sessionCookie ?? '' },
    });
    expect(logout.status).toBe(302);
    expect(logout.headers.get('location')).toContain('id_token_hint=');
  });

  it('guards master data and ignores a tenant header', async () => {
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);

    const open = await fetch(`${baseUrl}/v1/master-data`);
    expect(open.status).toBe(401);
    await expect(open.json()).resolves.toMatchObject({ code: 'AUTH-001' });

    const tenantId = uuidv7();
    const ownerId = uuidv7();
    const owner = await signAccess({ subject: ownerId, tenantId });
    const allowed = await fetch(`${baseUrl}/v1/master-data`, {
      headers: { authorization: `Bearer ${owner}`, 'x-tenant-id': uuidv7() },
    });
    expect(allowed.status).toBe(200);
    const menu = await fetch(`${baseUrl}/auth/menu`, {
      headers: { authorization: `Bearer ${owner}`, 'x-tenant-id': uuidv7() },
    });
    const menuBody = (await menu.json()) as { user: { tenantId: string } };
    expect(menuBody.user.tenantId).toBe(tenantId);

    const second = await signAccess({ subject: uuidv7(), tenantId });
    const denied = await fetch(`${baseUrl}/v1/master-data`, {
      headers: { authorization: `Bearer ${second}` },
    });
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toMatchObject({ code: 'AUTH-005' });

    const foreign = await signAccess({ subject: ownerId, tenantId: uuidv7() });
    const rejected = await fetch(`${baseUrl}/auth/menu`, {
      headers: { authorization: `Bearer ${foreign}` },
    });
    expect(rejected.status).toBe(403);
    await expect(rejected.json()).resolves.toMatchObject({ code: 'AUTH-004' });
  });

  it('writes an organisation through the shared pipeline', async () => {
    const tenantId = uuidv7();
    const ownerId = uuidv7();
    const owner = await signAccess({ subject: ownerId, tenantId });
    const created = await fetch(`${baseUrl}/v1/master-data/organisation`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'NW', name: 'Northwind', tenantId: uuidv7() }),
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as {
      data: { id: string; code: string; name: string; version: number };
    };
    expect(createdBody.data.code).toBe('NW');
    expect(createdBody.data.name).toBe('Northwind');
    expect(createdBody.data.version).toBe(1);

    const stale = await fetch(`${baseUrl}/v1/master-data/organisation`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ink', version: 0 }),
    });
    expect(stale.status).toBe(400);

    const conflict = await fetch(`${baseUrl}/v1/master-data/organisation`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ink', version: 9 }),
    });
    expect(conflict.status).toBe(409);
    await expect(conflict.json()).resolves.toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 1, server: { code: 'NW', name: 'Northwind' } },
    });

    const invalid = await fetch(`${baseUrl}/v1/master-data/organisation`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ code: '', name: '' }),
    });
    expect(invalid.status).toBe(400);
    const invalidBody = (await invalid.json()) as { code: string; fields: { field: string }[] };
    expect(invalidBody.code).toBe('WRITE-001');
    expect(invalidBody.fields.map((field) => field.field)).toEqual(
      expect.arrayContaining(['code', 'name']),
    );

    const second = await signAccess({ subject: uuidv7(), tenantId });
    const denied = await fetch(`${baseUrl}/v1/master-data/organisation`, {
      method: 'POST',
      headers: { authorization: `Bearer ${second}`, 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'OT', name: 'Other' }),
    });
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toMatchObject({ code: 'AUTH-005' });
  });

  it('returns company where-used lines and blocks deactivate while a branch is active', async () => {
    const tenantId = uuidv7();
    const ownerId = uuidv7();
    const owner = await signAccess({ subject: ownerId, tenantId });
    const legal = {
      registeredName: 'Demo Textiles (Pvt) Ltd',
      registrationNo: 'PV-100',
      taxNo: 'VAT-100',
      registeredAddress: '1 Harbour Road',
    };
    const created = await fetch(`${baseUrl}/v1/master-data/organisation/companies`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'metals', name: 'Metals', ...legal }),
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as { data: { id: string; version: number } };

    const empty = await fetch(`${baseUrl}/v1/master-data/organisation/companies/metals/where-used`, {
      headers: { authorization: `Bearer ${owner}` },
    });
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toEqual({ data: { items: [], blocked: false } });

    const branch = await fetch(`${baseUrl}/v1/master-data/organisation/branches`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        code: 'KAT',
        companyId: createdBody.data.id,
        name: 'Main Branch',
        address: 'Export Processing Zone',
        latitude: 7.17,
        longitude: 79.88,
        timeZone: 'Asia/Kolkata',
        ...legal,
      }),
    });
    expect(branch.status).toBe(200);

    const listed = await fetch(`${baseUrl}/v1/master-data/organisation/companies/metals/where-used`, {
      headers: { authorization: `Bearer ${owner}` },
    });
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as {
      data: { items: { kind: string; code: string; name: string }[]; blocked: boolean };
    };
    expect(listedBody.data.blocked).toBe(true);
    expect(listedBody.data.items).toEqual([
      expect.objectContaining({ kind: 'branch', code: 'KAT', name: 'Main Branch' }),
    ]);

    const blocked = await fetch(`${baseUrl}/v1/master-data/organisation/companies/metals/status`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ active: false, version: createdBody.data.version }),
    });
    expect(blocked.status).toBe(400);
    await expect(blocked.json()).resolves.toMatchObject({
      code: 'WRITE-001',
      message:
        'Metals has active branches or warehouses. Deactivate is blocked until they are inactive.',
    });

    const second = await signAccess({ subject: uuidv7(), tenantId });
    const denied = await fetch(`${baseUrl}/v1/master-data/organisation/companies/metals/where-used`, {
      headers: { authorization: `Bearer ${second}` },
    });
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toMatchObject({ code: 'AUTH-005' });
  });

  it('creates a user for the owner and refuses a user without manage', async () => {
    const tenantId = uuidv7();
    const ownerId = uuidv7();
    const owner = await signAccess({ subject: ownerId, tenantId });
    const roles = await fetch(`${baseUrl}/v1/access/roles`, {
      headers: { authorization: `Bearer ${owner}` },
    });
    expect(roles.status).toBe(200);
    const roleBody = (await roles.json()) as { data: { rows: { id: string; code: string }[] } };
    const ownerRole = roleBody.data.rows.find((row) => row.code === 'owner');
    if (!ownerRole) {
      throw new Error('The owner role was not bootstrapped.');
    }
    const created = await fetch(`${baseUrl}/v1/access/users`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        employeeCode: 'EMP-ADA',
        email: 'ada@example.com',
        displayName: 'Ada',
        identityCheck: identityCheck(),
        tenantId: uuidv7(),
        assignments: [{ level: 'corporate', roleId: ownerRole.id }],
      }),
    });
    expect(created.status).toBe(200);
    expect(created.headers.get('cache-control')).toBe('no-store');
    const createdBody = (await created.json()) as {
      data: { employeeCode: string; email: string; displayName: string; active: boolean };
      issued: { temporaryPassword: string };
    };
    expect(createdBody.issued.temporaryPassword).toBe('ABCD-EFGH-JKLM');
    expect(JSON.stringify(createdBody.data)).not.toContain('ABCD-EFGH-JKLM');
    expect(createdBody.data).toMatchObject({
      employeeCode: 'EMP-ADA',
      email: 'ada@example.com',
      displayName: 'Ada',
      active: true,
    });
    const second = await signAccess({ subject: uuidv7(), tenantId });
    const denied = await fetch(`${baseUrl}/v1/access/users`, {
      method: 'POST',
      headers: { authorization: `Bearer ${second}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        employeeCode: 'EMP-OTHER',
        displayName: 'Other',
        identityCheck: identityCheck(),
        assignments: [{ level: 'corporate', roleId: ownerRole.id }],
      }),
    });
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toMatchObject({ code: 'AUTH-005' });
  });
});

function currentIssuer(): TestIssuer {
  if (!issuer) {
    throw new Error('The test issuer is not ready.');
  }
  return issuer;
}

function endpointsFor(iss: string): OidcEndpoints {
  return {
    issuer: iss,
    authorizationEndpoint: `${iss}/authorize`,
    tokenEndpoint: `${iss}/token`,
    endSessionEndpoint: `${iss}/end`,
    jwksUri: `${iss}/jwks`,
  };
}

function signAccess(input: { subject: string; tenantId: string }): Promise<string> {
  return currentIssuer().issueAccessToken({
    id: input.subject,
    tenantId: input.tenantId,
    loginId: `E-${input.subject}`,
  });
}

function identityCheck() {
  return {
    checkedBy: 'Desk Dev',
    method: 'id-card-seen',
    checkedAt: new Date(Date.now() - 60_000).toISOString(),
  };
}

function signId(nonce: string, subject: string): Promise<string> {
  return currentIssuer().issueIdToken({ subject, nonce, audience: clientId });
}

function cookiePair(setCookies: string[], name: string): string | undefined {
  return setCookies.find((value) => value.startsWith(`${name}=`))?.split(';')[0];
}

/** The harness token lasts 15 minutes. The session row is what the api refreshes on. */
function expireBrowserSession(
  tenantId: string,
  userId: string,
  resolver: ScopeResolver,
): Promise<void> {
  return withScopedTransaction(
    database.app,
    { tenantId, userId, assignment: { level: 'corporate' } },
    resolver,
    async (tx) => {
      const rows = await tx.select().from(sessionExpiry);
      for (const row of rows) {
        await tx
          .update(sessionExpiry)
          .set({ accessExpiresAt: new Date(0), updatedAt: new Date(), version: row.version + 1 })
          .where(eq(sessionExpiry.id, row.id));
      }
    },
  );
}
