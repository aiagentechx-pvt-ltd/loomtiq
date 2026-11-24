import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import {
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  permissionKey,
  PermissionCatalogue,
  type OidcEndpoints,
  type TokenSet,
} from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import type { IdentityDirectory, OtherSessionsRequest, PolicyLevelData } from '@loomtiq/access';
import { authorisedBranchSchema, endOtherSessionsSchema, profileSchema } from '@loomtiq/contracts';
import { createEmployee, permissions as workforcePermissions } from '@loomtiq/workforce';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const redirectUri = `${webOrigin}/auth/callback`;

interface Reply {
  status: number;
  text: string;
  body: Record<string, unknown> & { data?: unknown };
}

type Assignment = { level: 'corporate' } | { level: 'branch'; branchId: string };

describe('my profile, default branch and other sessions', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  /** Who the next sign-in is for. */
  let signingIn = { userId: '', tenantId: '', loginId: '' };
  /** Sign-ins IAM holds outside the product's browser sessions (the field app), per user. */
  const iamOnly = new Map<string, string[]>();
  const counted: OtherSessionsRequest[] = [];
  const ended: OtherSessionsRequest[] = [];
  let changedAt: Date | null = null;
  const catalogue = new PermissionCatalogue();
  catalogue.register(workforcePermissions);

  const identity = {
    readPolicy: (): Promise<PolicyLevelData> =>
      Promise.resolve({
        id: uuidv7(),
        version: 1,
        updatedAt: new Date(),
        updatedBy: 'test',
        overrides: {},
        // Several browser sessions of one person stay side by side.
        values: { singleSessionPerChannel: { value: false, source: 'customer' } },
      }),
    readPasswordChangedAt: () => Promise.resolve(changedAt),
    countOtherSessions: (input: OtherSessionsRequest) => {
      counted.push(input);
      return Promise.resolve(iamOnly.get(input.userId)?.length ?? 0);
    },
    endOtherSessions: (input: OtherSessionsRequest) => {
      ended.push(input);
      const ids = iamOnly.get(input.userId) ?? [];
      iamOnly.delete(input.userId);
      return Promise.resolve({ endedRefreshTokenIds: ids });
    },
    takeSignInEvents: () => Promise.resolve([]),
    acknowledgeSignInEvents: () => Promise.resolve(),
  } as unknown as IdentityDirectory;

  function tenant(index: 0 | 1): SeededTenant {
    const found = database.fixture.tenants[index];
    if (!found) {
      throw new Error('the fixture needs two tenants');
    }
    return found;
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

  interface TestUser {
    id: string;
    tenantId: string;
    code: string;
    roleId: string;
    token: () => Promise<string>;
  }

  async function makeUser(
    code: string,
    assignments: Assignment[],
    on: SeededTenant = tenant(0),
  ): Promise<TestUser> {
    const id = uuidv7();
    const roleId = uuidv7();
    await sql(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, on.id, code, `Name of ${code}`],
    );
    await sql(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $5)`,
      [roleId, on.id, `role-${code}`, `Role of ${code}`, id],
    );
    for (const assignment of assignments) {
      await sql(
        `insert into access.scope_assignment
           (id, tenant_id, user_id, role_id, level, branch_id, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $3, $3)`,
        [
          uuidv7(),
          on.id,
          id,
          roleId,
          assignment.level,
          'branchId' in assignment ? assignment.branchId : null,
        ],
      );
    }
    return {
      id,
      tenantId: on.id,
      code,
      roleId,
      token: () => issuer.issueAccessToken({ id, tenantId: on.id, loginId: code }),
    };
  }

  /** A browser sign-in through the provider's redirect, as session.integration.spec does. */
  async function signIn(user: TestUser): Promise<string> {
    signingIn = { userId: user.id, tenantId: user.tenantId, loginId: user.code };
    const login = await fetch(`${baseUrl}/auth/login`, { redirect: 'manual' });
    const authorize = new URL(login.headers.get('location') ?? '', baseUrl);
    const oidcCookie = cookiePair(login.headers.getSetCookie(), 'loomtiq_oidc');
    const callback = await fetch(
      `${baseUrl}/auth/callback?code=${encodeURIComponent(authorize.searchParams.get('nonce') ?? '')}&state=${encodeURIComponent(authorize.searchParams.get('state') ?? '')}`,
      { redirect: 'manual', headers: { cookie: oidcCookie ?? '' } },
    );
    const cookie = cookiePair(callback.headers.getSetCookie(), 'lq_session');
    if (!cookie) {
      throw new Error(`the sign-in did not start a session: ${callback.headers.get('location')}`);
    }
    return cookie;
  }

  async function call(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    who: { cookie: string } | { bearer: string },
    body?: unknown,
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...('cookie' in who ? { cookie: who.cookie } : { authorization: `Bearer ${who.bearer}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      text,
      body: text ? (JSON.parse(text) as Reply['body']) : {},
    };
  }

  async function profileOf(who: { cookie: string } | { bearer: string }) {
    const reply = await call('GET', '/auth/profile', who);
    expect(reply.status).toBe(200);
    return profileSchema.parse(reply.body.data);
  }

  async function defaultOf(bearer: string): Promise<string | null> {
    const reply = await call('GET', '/auth/branches', { bearer });
    expect(reply.status).toBe(200);
    const listed = authorisedBranchSchema.array().parse(reply.body.data);
    return listed.find((branch) => branch.isDefault)?.id ?? null;
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const endpoints: OidcEndpoints = {
      issuer: issuer.issuer,
      authorizationEndpoint: `${issuer.issuer}/authorize`,
      tokenEndpoint: `${issuer.issuer}/token`,
      endSessionEndpoint: `${issuer.issuer}/end`,
      jwksUri: `${issuer.issuer}/jwks`,
    };
    const tokens = async (nonce: string): Promise<TokenSet> => ({
      accessToken: await issuer.issueAccessToken({
        id: signingIn.userId,
        tenantId: signingIn.tenantId,
        loginId: signingIn.loginId,
      }),
      refreshToken: `refresh-${uuidv7()}`,
      idToken: nonce
        ? await issuer.issueIdToken({ subject: signingIn.userId, nonce, audience: clientId })
        : null,
      expiresIn: 600,
    });
    const oidc = {
      authorizationUrl: (input: { state: string; nonce: string; codeChallenge: string }) =>
        Promise.resolve(
          authorizeUrl(endpoints, {
            clientId,
            redirectUri,
            audience: issuer.audience,
            state: input.state,
            nonce: input.nonce,
            codeChallenge: input.codeChallenge,
          }),
        ),
      exchangeCode: (input: { code: string }) => tokens(input.code),
      refresh: () => tokens(''),
      endSessionUrl: (idToken: string) =>
        Promise.resolve(
          endSessionUrl(endpoints, { clientId, postLogoutRedirectUri: `${webOrigin}/`, idToken }),
        ),
    };
    const env: AppEnv = {
      NODE_ENV: 'development',
      PORT: 0,
      DATABASE_URL: database.appUrl,
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      iamIssuer: issuer.issuer,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: redirectUri,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      AUTH_WEB_ORIGIN: webOrigin,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    };
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, oidc, resolver: orgScopeResolver(database.app), identity },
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
    iamOnly.clear();
    counted.length = 0;
    ended.length = 0;
    changedAt = null;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('refuses all three routes without a sign-in', async () => {
    for (const [method, path] of [
      ['GET', '/auth/profile'],
      ['PATCH', '/auth/default-branch'],
      ['POST', '/auth/sessions/end-others'],
    ] as const) {
      const response = await fetch(`${baseUrl}${path}`, { method });
      expect(response.status).toBe(401);
    }
  });

  describe('GET /auth/profile', () => {
    it('answers a user with no employee record with employee null, and the rest of the profile', async () => {
      const home = tenant(0);
      const user = await makeUser('ADMIN-1', [{ level: 'corporate' }]);
      changedAt = new Date('2026-10-01T06:30:00.000Z');
      const data = await profileOf({ bearer: await user.token() });
      expect(data.employee).toBeNull();
      expect(data.roles).toEqual([{ id: user.roleId, name: 'Role of ADMIN-1' }]);
      const codes = [...home.branches].map((branch) => branch.code).sort();
      expect(data.branches.map((branch) => branch.code)).toEqual(codes);
      expect(data.branches.map((branch) => branch.id).sort()).toEqual(
        home.branches.map((branch) => branch.id).sort(),
      );
      expect(Object.keys(data.branches[0] ?? {}).sort()).toEqual(['code', 'id', 'name']);
      expect(data.defaultBranchId).toBeNull();
      expect(data.passwordChangedAt).toBe('2026-10-01T06:30:00.000Z');
      expect(data.lastSignInAt).toBeNull();
      expect(data.otherSessions).toBe(0);
    });

    it("shows the employee's code, name, designation, work email and status from Workforce", async () => {
      const home = tenant(0);
      const head = home.users.corporate;
      const company = home.companies[0];
      const branch = home.branches.find((item) => item.companyId === company?.id);
      if (!company || !branch) {
        throw new Error('the fixture needs a company with a branch');
      }
      await createEmployee(
        {
          db: database.app,
          auth: { tenantId: head.tenantId, userId: head.id, assignment: head.assignment },
          resolver: orgScopeResolver(database.app),
          catalogue,
          granted: new Set(workforcePermissions.map(permissionKey)),
          actor: { type: 'user', id: head.id, label: head.email },
        },
        {
          code: 'EMP-77',
          fullName: 'Asha Rao',
          designation: 'Plant manager',
          dateOfJoining: '2024-04-01',
          workEmail: 'asha@example.com',
          mobile: '+91 98765 43210',
          companyId: company.id,
          homeBranchId: branch.id,
        },
      );
      const user = await makeUser('EMP-77', [{ level: 'branch', branchId: branch.id }]);
      const data = await profileOf({ bearer: await user.token() });
      expect(data.employee).toEqual({
        code: 'EMP-77',
        name: 'Asha Rao',
        designation: 'Plant manager',
        workEmail: 'asha@example.com',
        status: 'active',
      });
      expect(data.branches.map((item) => item.id)).toEqual([branch.id]);
    });

    it("reads only the caller's own tenant, and asks IAM about the caller's organisation only", async () => {
      const away = tenant(1);
      const user = await makeUser('AWAY-1', [{ level: 'corporate' }], away);
      const data = await profileOf({ bearer: await user.token() });
      expect(data.branches.map((branch) => branch.id).sort()).toEqual(
        away.branches.map((branch) => branch.id).sort(),
      );
      const homeIds = new Set(tenant(0).branches.map((branch) => branch.id));
      expect(data.branches.some((branch) => homeIds.has(branch.id))).toBe(false);
      expect(counted.at(-1)).toMatchObject({ organizationId: away.id, userId: user.id });
    });
  });

  describe('POST /auth/sessions/end-others', () => {
    it('ends what the profile counted, keeps the session that asked, and then counts 0', async () => {
      const user = await makeUser('EMP-1', [{ level: 'corporate' }]);
      const first = await signIn(user);
      const second = await signIn(user);
      const mine = await signIn(user);
      // One sign-in on the field app, which has no browser session.
      iamOnly.set(user.id, [uuidv7()]);

      const before = await profileOf({ cookie: mine });
      expect(before.otherSessions).toBe(3);
      // The sign-in before this one.
      expect(before.lastSignInAt).not.toBeNull();
      // IAM is told which token stays and which tokens the two other browser sessions hold.
      const asked = counted.at(-1);
      expect(asked?.organizationId).toBe(user.tenantId);
      expect(asked?.keepRefreshToken).toMatch(/^refresh-/);
      expect(asked?.browserRefreshTokens).toHaveLength(2);
      expect(asked?.browserRefreshTokens).not.toContain(asked?.keepRefreshToken);

      const reply = await call('POST', '/auth/sessions/end-others', { cookie: mine });
      expect(reply.status).toBe(200);
      expect(endOtherSessionsSchema.parse(reply.body.data)).toEqual({
        ended: before.otherSessions,
      });
      expect(ended.at(-1)?.keepRefreshToken).toBe(asked?.keepRefreshToken);

      // The session that asked stays signed in; the others are gone.
      expect((await profileOf({ cookie: mine })).otherSessions).toBe(0);
      for (const cookie of [first, second]) {
        const gone = await call('GET', '/auth/profile', { cookie });
        expect(gone.status).toBe(401);
        expect(gone.body.code).toBe('AUTH-007');
      }

      const rows = await sql<{ entity_id: string; after_value: unknown }>(
        `select entity_id, after_value from audit.audit_entry
          where tenant_id = $1 and entity = 'session_termination' and field_name = 'reason'`,
        [user.tenantId],
      );
      expect(rows).toHaveLength(3);
      expect(rows.every((row) => row.after_value === 'ended-by-user')).toBe(true);

      const again = await call('POST', '/auth/sessions/end-others', { cookie: mine });
      expect(again.status).toBe(200);
      expect(again.body.data).toEqual({ ended: 0 });
    });

    it('ends every browser session for a bearer request, which has none of its own (as 4.3)', async () => {
      const user = await makeUser('EMP-4', [{ level: 'corporate' }]);
      const browser = await signIn(user);
      const bearer = await user.token();
      expect((await profileOf({ bearer })).otherSessions).toBe(1);
      const reply = await call('POST', '/auth/sessions/end-others', { bearer });
      expect(reply.body.data).toEqual({ ended: 1 });
      expect(ended.at(-1)?.keepRefreshToken).toBeNull();
      expect((await call('GET', '/auth/profile', { cookie: browser })).status).toBe(401);
    });

    it("never touches another user's sessions", async () => {
      const user = await makeUser('EMP-2', [{ level: 'corporate' }]);
      const other = await makeUser('EMP-3', [{ level: 'corporate' }]);
      const theirs = await signIn(other);
      const mine = await signIn(user);
      const reply = await call('POST', '/auth/sessions/end-others', { cookie: mine });
      expect(reply.body.data).toEqual({ ended: 0 });
      expect((await call('GET', '/auth/profile', { cookie: theirs })).status).toBe(200);
    });
  });

  describe('PATCH /auth/default-branch', () => {
    function twoBranches(): [string, string] {
      const [first, second] = [...tenant(0).branches]
        .map((branch) => branch.id)
        .sort((left, right) => left.localeCompare(right));
      if (!first || !second) {
        throw new Error('the fixture needs two branches');
      }
      return [first, second];
    }

    it('sets the configured default, audited as a field change on the user, and null clears it', async () => {
      const [, second] = twoBranches();
      const user = await makeUser('EMP-10', [{ level: 'corporate' }]);
      const bearer = await user.token();
      // A first sign-in with several branches: no default until one is configured (4.5).
      expect(await defaultOf(bearer)).toBeNull();

      const set = await call('PATCH', '/auth/default-branch', { bearer }, { branchId: second });
      expect(set.status).toBe(204);
      expect(set.text).toBe('');
      expect((await profileOf({ bearer })).defaultBranchId).toBe(second);
      expect(await defaultOf(bearer)).toBe(second);

      const cleared = await call('PATCH', '/auth/default-branch', { bearer }, { branchId: null });
      expect(cleared.status).toBe(204);
      expect((await profileOf({ bearer })).defaultBranchId).toBeNull();
      // The 4.2 rule falls through: nothing is the default again.
      expect(await defaultOf(bearer)).toBeNull();

      const audit = await sql<{ before_value: unknown; after_value: unknown; action: string }>(
        `select before_value, after_value, action from audit.audit_entry
          where tenant_id = $1 and entity = 'app_user' and entity_id = $2
            and field_name = 'default_branch_id'
          order by occurred_at`,
        [user.tenantId, user.id],
      );
      expect(audit).toEqual([
        { before_value: null, after_value: second, action: 'update' },
        { before_value: second, after_value: null, action: 'update' },
      ]);
    });

    it('refuses a branch outside the user scope, and one of another tenant, as WRITE-001 on branchId', async () => {
      const [first, second] = twoBranches();
      const user = await makeUser('EMP-11', [{ level: 'branch', branchId: first }]);
      const bearer = await user.token();
      const awayBranch = tenant(1).branches[0]?.id;
      for (const branchId of [second, awayBranch]) {
        const reply = await call('PATCH', '/auth/default-branch', { bearer }, { branchId });
        expect(reply.status).toBe(400);
        expect(reply.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'branchId' }] });
      }
      expect((await profileOf({ bearer })).defaultBranchId).toBeNull();
    });

    it('refuses an inactive branch the scope still reaches as WRITE-001 on branchId', async () => {
      const [first] = twoBranches();
      const user = await makeUser('EMP-12', [{ level: 'corporate' }]);
      await sql('update org.branch set active = false where id = $1', [first]);
      const reply = await call(
        'PATCH',
        '/auth/default-branch',
        { bearer: await user.token() },
        { branchId: first },
      );
      expect(reply.status).toBe(400);
      expect(reply.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'branchId' }] });
    });

    it('refuses a value that is not a branch id as WRITE-001 on branchId', async () => {
      const user = await makeUser('EMP-13', [{ level: 'corporate' }]);
      const reply = await call(
        'PATCH',
        '/auth/default-branch',
        { bearer: await user.token() },
        { branchId: 'not-a-uuid' },
      );
      expect(reply.status).toBe(400);
      expect(reply.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'branchId' }] });
    });
  });
});

function cookiePair(setCookies: string[], name: string): string | undefined {
  return setCookies
    .map((cookie) => cookie.split(';')[0] ?? '')
    .find((pair) => pair.startsWith(`${name}=`));
}
