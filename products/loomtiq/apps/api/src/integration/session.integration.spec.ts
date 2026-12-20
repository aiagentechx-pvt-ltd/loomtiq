import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { pgSchema, timestamp, uuid } from 'drizzle-orm/pg-core';
import {
  authorizeUrl,
  createAccessTokenVerifier,
  endSessionUrl,
  type OidcEndpoints,
  type TokenSet,
} from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import type {
  IdentityDirectory,
  PolicyLevelData,
  UnlockCheckRequest,
  UnlockCheckResult,
} from '@loomtiq/access';
import { sessionViewSchema, workingContextSchema } from '@loomtiq/contracts';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const redirectUri = `${webOrigin}/auth/callback`;
const database = useTestDatabase();

/** The columns the tests move to make time pass. The table stays in access. */
const sessionClock = pgSchema('access').table('browser_session', {
  id: uuid('id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  lastActivityAt: timestamp('last_activity_at', { withTimezone: true, mode: 'date' }).notNull(),
});

interface Reply {
  status: number;
  body: Record<string, unknown> & { data?: unknown };
}

describe('session routes over HTTP', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let policy: Record<string, number | boolean> = {};
  let unlockAnswer: UnlockCheckResult = 'ok';
  /** The ID token's auth_time: undefined is now, a number is seconds since the epoch, null leaves it out. */
  let authTime: number | null | undefined;
  /** The `keep_signed_in` claim IAM would put in the ID token: undefined leaves it out. */
  let keepClaim: unknown;
  let unlockChecks: UnlockCheckRequest[] = [];
  // A new customer for each test: the api reuses a customer's policy for a short while.
  let tenantId = uuidv7();
  let userId = uuidv7();

  function policyLevel(): PolicyLevelData {
    return {
      id: uuidv7(),
      version: 1,
      updatedAt: new Date(),
      updatedBy: 'test',
      overrides: {},
      values: Object.fromEntries(
        Object.entries(policy).map(([key, value]) => [key, { value, source: 'customer' }]),
      ),
    };
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const endpoints = endpointsFor(issuer.issuer);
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
    const tokens = async (nonce: string): Promise<TokenSet> => ({
      accessToken: await issuer.issueAccessToken({ id: userId, tenantId, loginId: 'E-0001' }),
      refreshToken: 'refresh-token',
      idToken: nonce
        ? await issuer.issueIdToken({
            subject: userId,
            nonce,
            audience: clientId,
            authTime,
            keepSignedIn: keepClaim,
          })
        : null,
      expiresIn: 600,
    });
    const oidc = {
      authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }) {
        return Promise.resolve(
          authorizeUrl(endpoints, {
            clientId,
            redirectUri,
            audience: issuer.audience,
            state: input.state,
            nonce: input.nonce,
            codeChallenge: input.codeChallenge,
          }),
        );
      },
      exchangeCode: (input: { code: string }) => tokens(input.code),
      refresh: () => tokens(''),
      endSessionUrl(idToken: string) {
        return Promise.resolve(
          endSessionUrl(endpoints, {
            clientId,
            postLogoutRedirectUri: `${webOrigin}/`,
            idToken,
          }),
        );
      },
    };
    const identity = {
      readPolicy: () => Promise.resolve(policyLevel()),
      checkUnlockPassword: (input: UnlockCheckRequest) => {
        unlockChecks.push(input);
        return Promise.resolve(unlockAnswer);
      },
      takeSignInEvents: () => Promise.resolve([]),
      acknowledgeSignInEvents: () => Promise.resolve(),
      readPasswordChangedAt: () => Promise.resolve(null),
      countOtherSessions: () => Promise.resolve(0),
      endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
      endSignIns: () => Promise.resolve(),
    } as unknown as IdentityDirectory;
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
    tenantId = uuidv7();
    userId = uuidv7();
    policy = {};
    unlockAnswer = 'ok';
    authTime = undefined;
    keepClaim = undefined;
    unlockChecks = [];
  });

  afterAll(async () => {
    await app?.close();
  });

  /** Moves the person's sessions back in time, as waiting would. */
  function backdate(moved: { createdAt?: Date; lastActivityAt?: Date }): Promise<void> {
    return withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      orgScopeResolver(database.app),
      async (tx) => {
        await tx.update(sessionClock).set(moved);
      },
    );
  }

  const idleTenMinutes = (): Promise<void> =>
    backdate({ lastActivityAt: new Date(Date.now() - 10 * 60_000) });

  /** The sign-in the browser makes: `/auth/login`, then the provider's redirect to `/auth/callback`. */
  async function signIn(keep?: unknown, query = ''): Promise<{ cookie: string; location: string }> {
    keepClaim = keep;
    const login = await fetch(`${baseUrl}/auth/login${query}`, { redirect: 'manual' });
    const authorize = new URL(login.headers.get('location') ?? '', baseUrl);
    if (login.status !== 302 || !authorize.searchParams.get('state')) {
      return { cookie: '', location: login.headers.get('location') ?? '' };
    }
    const oidcCookie = cookiePair(login.headers.getSetCookie(), 'loomtiq_oidc');
    const callback = await fetch(
      `${baseUrl}/auth/callback?code=${encodeURIComponent(authorize.searchParams.get('nonce') ?? '')}&state=${encodeURIComponent(authorize.searchParams.get('state') ?? '')}`,
      { redirect: 'manual', headers: { cookie: oidcCookie ?? '' } },
    );
    return {
      cookie: cookiePair(callback.headers.getSetCookie(), 'lq_session') ?? '',
      location: callback.headers.get('location') ?? '',
    };
  }

  async function call(
    method: 'GET' | 'POST',
    path: string,
    cookie: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        'user-agent': 'vitest-agent',
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let parsed: Reply['body'] = {};
    try {
      parsed = text ? (JSON.parse(text) as Reply['body']) : {};
    } catch {
      // Not JSON: a redirect or an empty reply.
    }
    return { status: response.status, body: parsed };
  }

  it('reports the state, takes a heartbeat as 204, and refuses a locked session on every other call', async () => {
    const { cookie } = await signIn(true);
    expect(cookie).not.toBe('');
    const active = await call('GET', '/auth/session', cookie);
    expect(active.status).toBe(200);
    expect(sessionViewSchema.parse(active.body.data)).toMatchObject({
      state: 'active',
      idleLimitSeconds: 300,
      warnAtSeconds: 240,
      keepSignedIn: true,
    });
    const beat = await fetch(`${baseUrl}/auth/session/activity`, {
      method: 'POST',
      headers: { cookie },
    });
    expect(beat.status).toBe(204);
    expect(await beat.text()).toBe('');

    await idleTenMinutes();
    const locked = await call('GET', '/auth/session', cookie);
    expect(locked.status).toBe(200);
    expect(sessionViewSchema.parse(locked.body.data).state).toBe('locked');

    const refused: [string, string, unknown?][] = [
      ['GET', '/auth/menu'],
      ['GET', '/auth/context'],
      ['GET', '/auth/password-rules'],
      ['POST', '/auth/refresh'],
      ['POST', '/auth/session/activity'],
      ['POST', '/auth/change-password', { currentPassword: 'a', newPassword: 'b' }],
      ['POST', '/auth/active-branch', { branchId: uuidv7() }],
      ['GET', '/v1/master-data'],
      ['GET', '/v1/access/users'],
    ];
    for (const [method, path, body] of refused) {
      const reply = await call(method as 'GET' | 'POST', path, cookie, body);
      expect([path, reply.status, reply.body.code]).toEqual([path, 403, 'AUTH-011']);
    }
  });

  it('ACC-FA01 TC3 answers /auth/context to a bearer token as it does to the cookie', async () => {
    const { cookie } = await signIn(true);
    expect(cookie).not.toBe('');
    const bearer = await issuer.issueAccessToken({ id: userId, tenantId, loginId: 'E-0001' });

    const byCookie = await call('GET', '/auth/context', cookie);
    const byBearer = await call('GET', '/auth/context', '', undefined, {
      authorization: `Bearer ${bearer}`,
    });

    expect([byCookie.status, byBearer.status]).toEqual([200, 200]);
    const expected = workingContextSchema.parse(byCookie.body.data);
    expect(workingContextSchema.parse(byBearer.body.data)).toEqual(expected);
    expect(expected.businessDate).toBeNull();
  });

  it('lets a locked session sign out, and opens it with the password', async () => {
    const { cookie } = await signIn(true);
    await idleTenMinutes();
    expect((await call('GET', '/auth/menu', cookie)).body.code).toBe('AUTH-011');

    unlockAnswer = 'wrong';
    const wrong = await call('POST', '/auth/session/unlock', cookie, { password: 'nope' });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'password', message: 'access.password.error.current' }],
    });
    unlockAnswer = 'busy';
    expect((await call('POST', '/auth/session/unlock', cookie, { password: 'x' })).status).toBe(
      503,
    );
    expect((await call('POST', '/auth/session/unlock', cookie, {})).status).toBe(400);

    unlockAnswer = 'ok';
    const unlocked = await call(
      'POST',
      '/auth/session/unlock',
      cookie,
      { password: 'right' },
      {
        // A client's own claim about its address is never read.
        'x-forwarded-for': '198.51.100.99',
      },
    );
    expect(unlocked.status).toBe(200);
    expect(unlocked.body).toMatchObject({ user: { tenantId, id: userId, loginId: 'E-0001' } });
    expect(unlockChecks.at(-1)).toMatchObject({
      organizationId: tenantId,
      userId,
      client: { ip: expect.stringMatching(/^(127\.0\.0\.1|::1)$/), userAgent: 'vitest-agent' },
    });
    expect((await call('GET', '/auth/menu', cookie)).status).toBe(200);

    await idleTenMinutes();
    expect((await call('GET', '/auth/menu', cookie)).body.code).toBe('AUTH-011');
    const out = await call('POST', '/auth/logout', cookie);
    expect(out.status).toBe(302);
  });

  it('ends an idle session that did not keep the sign-in, as AUTH-007, and still reports it expired', async () => {
    const { cookie } = await signIn();
    await idleTenMinutes();
    const refused = await call('GET', '/auth/menu', cookie);
    expect([refused.status, refused.body.code]).toEqual([401, 'AUTH-007']);
    const view = await call('GET', '/auth/session', cookie);
    expect(sessionViewSchema.parse(view.body.data).state).toBe('expired');
    const unlock = await call('POST', '/auth/session/unlock', cookie, { password: 'x' });
    expect([unlock.status, unlock.body.code]).toEqual([401, 'AUTH-007']);
    expect(unlockChecks).toHaveLength(0);
  });

  it('ends any session at its absolute lifetime', async () => {
    const { cookie } = await signIn(true);
    await backdate({ createdAt: new Date(Date.now() - 13 * 60 * 60_000) });
    const refused = await call('GET', '/auth/menu', cookie);
    expect([refused.status, refused.body.code]).toEqual([401, 'AUTH-007']);
  });

  it('answers AUTH-012 on the next call of a session a newer sign-in replaced', async () => {
    const first = await signIn();
    const second = await signIn();
    const replaced = await call('GET', '/auth/menu', first.cookie);
    expect([replaced.status, replaced.body.code]).toEqual([401, 'AUTH-012']);
    expect((await call('GET', '/auth/session', first.cookie)).body.code).toBe('AUTH-012');
    expect((await call('GET', '/auth/menu', second.cookie)).status).toBe(200);
  });

  it('keeps the first session when the policy does not ask for one per channel', async () => {
    policy = { singleSessionPerChannel: false };
    const first = await signIn();
    await signIn();
    expect((await call('GET', '/auth/menu', first.cookie)).status).toBe(200);
  });

  it('refuses "Keep me logged in" when the policy does not offer it, and a value that is not a boolean', async () => {
    policy = { keepSignedInAllowed: false };
    const refused = await signIn(true);
    expect(refused.cookie).toBe('');
    expect(refused.location).toBe(`${webOrigin}/?error=AUTH-008`);
    expect((await signIn('maybe')).location).toBe(`${webOrigin}/?error=AUTH-008`);
    // Signing in without it, or with false, is unaffected.
    expect((await signIn(false)).cookie).not.toBe('');
    expect((await signIn()).cookie).not.toBe('');
  });

  it('ignores a keepSignedIn query on /auth/login: the ID token claim is the only source', async () => {
    const { cookie } = await signIn(undefined, '?keepSignedIn=true');
    const view = await call('GET', '/auth/session', cookie);
    expect(sessionViewSchema.parse(view.body.data)).toMatchObject({ keepSignedIn: false });
    const ticked = await signIn(true, '?keepSignedIn=false');
    const tickedView = await call('GET', '/auth/session', ticked.cookie);
    expect(sessionViewSchema.parse(tickedView.body.data)).toMatchObject({ keepSignedIn: true });
  });

  it("refuses a callback whose code came from IAM's own session, not a password, and creates no session", async () => {
    const first = await signIn();
    expect(first.cookie).not.toBe('');
    await idleTenMinutes();
    // The person removed the prompt from the address: IAM answered with the old sign-in's time.
    authTime = Math.floor(Date.now() / 1000) - 3600;
    const again = await signIn();
    expect([again.cookie, again.location]).toEqual(['', `${webOrigin}/?error=AUTH-008`]);
    authTime = null;
    expect((await signIn()).location).toBe(`${webOrigin}/?error=AUTH-008`);
    // Nothing replaced the old session.
    expect((await call('GET', '/auth/menu', first.cookie)).status).toBe(401);
    expect((await call('GET', '/auth/menu', first.cookie)).body.code).toBe('AUTH-007');
  });

  it('asks nothing of a request with no session cookie', async () => {
    expect((await call('GET', '/auth/session', '')).status).toBe(401);
    expect((await call('POST', '/auth/session/unlock', '', { password: 'x' })).status).toBe(401);
    expect((await call('POST', '/auth/session/activity', '')).status).toBe(401);
  });
});

function endpointsFor(iss: string): OidcEndpoints {
  return {
    issuer: iss,
    authorizationEndpoint: `${iss}/authorize`,
    tokenEndpoint: `${iss}/token`,
    endSessionEndpoint: `${iss}/end`,
    jwksUri: `${iss}/jwks`,
  };
}

function cookiePair(setCookies: string[], name: string): string | undefined {
  return setCookies.find((value) => value.startsWith(`${name}=`))?.split(';')[0];
}
