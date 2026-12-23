import { createServer, request as httpRequest } from 'node:http';
import { createRemoteJWKSet, jwtVerify, decodeJwt } from 'jose';
import * as oauth from 'oauth4webapi';
import { currentDatabase, ensureDatabase, schemaExists } from './ensure-database.sql-escape.js';
import type { RunningIam } from './server.js';
import { loadEnv } from './env.js';
import { eq } from 'drizzle-orm';
import {
  createLogin,
  disableLogin,
  enableLogin,
  findLoginUserId,
  issueTemporaryPassword,
  updateLogin,
  type Iam,
} from './login.js';
import { addOrganizationHost } from './host.js';
import { account, login, organization, organizationHost, session, verification } from './schema.js';
import { revokeUser } from './revoke-user.js';
import { ensureNativeClient } from './ensure-client.js';
import { startIam } from './server.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

const secret = 'local-only-iam-secret-change-me-now';
const audience = 'http://localhost:3000';
const nativeClientId = 'loomtiq-field';
const nativeRedirectUri = 'com.loomtiq.field:/oauth/callback';
const unregisteredNativeRedirectUri = 'com.loomtiq.other:/oauth/callback';
const seedCode = 'EMP-0001';
const forbiddenClaims = ['role', 'roles', 'permission', 'permissions', 'branch', 'company'];

describe('iam oidc', () => {
  let stopDatabase: (() => Promise<void>) | undefined;
  let running: RunningIam;
  let base: string;

  beforeAll(async () => {
    const database = await openIamDatabase();
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const env = loadEnv({
      NODE_ENV: 'development',
      IAM_PORT: String(port),
      IAM_DATABASE_URL: database.url,
      BETTER_AUTH_SECRET: secret,
      IAM_BASE_URL: base,
      IAM_WEB_CLIENT_ID: 'loomtiq-web',
      IAM_NATIVE_CLIENT_ID: nativeClientId,
      IAM_NATIVE_REDIRECT_URIS: nativeRedirectUri,
      IAM_DISPLAY_NAME: 'loomtiq',
      IAM_WEB_REDIRECT_URIS: `${base}/oidc-callback`,
      IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${base}/signed-out`,
      IAM_API_AUDIENCE: audience,
      IAM_TRUSTED_ORIGINS: `${base},http://localhost:${port}`,
      IAM_SEED_LOGIN_ID: seedCode,
      IAM_SEED_HOSTS: '127.0.0.1',
      IAM_SEED_PASSWORD: 'seed-password',
      IAM_SEED_ORG_SLUG: 'demo',
      IAM_SEED_ORG_NAME: 'Demo',
    });
    running = await startIam(env);
    expect(await currentDatabase(database.url)).toBe(testDatabaseName(process.env));
    const adminUrl = externalAdminUrl(process.env);
    if (adminUrl) {
      const adminDatabase = new URL(adminUrl).pathname.replace(/^\//, '');
      if (adminDatabase !== testDatabaseName(process.env)) {
        expect(await schemaExists(adminUrl, 'iam')).toBe(false);
      }
    }
    stopDatabase = database.stop;
  });

  afterAll(async () => {
    await running?.close();
    await stopDatabase?.();
  });

  it('issues a tenant jwt through a generic oidc client', async () => {
    const health = await fetch(`${base}/health`);
    expect(await health.json()).toEqual({ status: 'ok' });

    const issuer = new URL(`${base}/api/auth`);
    const as = await oauth
      .discoveryRequest(issuer, { [oauth.allowInsecureRequests]: true })
      .then((response) => oauth.processDiscoveryResponse(issuer, response));
    const client: oauth.Client = {
      client_id: 'loomtiq-web',
      token_endpoint_auth_method: 'none',
    };
    const clientAuth = oauth.None();
    const redirectUri = `${base}/oidc-callback`;
    const jwksUri = as.jwks_uri;
    if (!as.authorization_endpoint || !jwksUri) {
      throw new Error('discovery document is missing authorization_endpoint or jwks_uri');
    }
    const jwks = createRemoteJWKSet(new URL(jwksUri));
    const first = await passwordLogin({
      base,
      as,
      client,
      redirectUri,
      issuer: issuer.href,
      jwks,
    });
    expect(first.accessToken.split('.').length).toBe(3);
    expect(first.tenantId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    // The placeholder email Better Auth holds must not leave IAM: not in the scope, not in userinfo.
    const userinfo = await fetch(`${base}/api/auth/oauth2/userinfo`, {
      headers: { authorization: `Bearer ${first.accessToken}` },
    });
    const userinfoText = await userinfo.text();
    expect(userinfo.status).toBe(200);
    expect(userinfoText).not.toContain('login.invalid');
    expect(userinfoText).not.toContain('email');

    const refreshed = await oauth.refreshTokenGrantRequest(
      as,
      client,
      clientAuth,
      first.refreshToken,
      {
        additionalParameters: { resource: audience },
        [oauth.allowInsecureRequests]: true,
      },
    );
    const rotated = await oauth.processRefreshTokenResponse(as, client, refreshed);
    expect(rotated.refresh_token).toBeTruthy();
    expect(rotated.refresh_token).not.toBe(first.refreshToken);
    const replay = await oauth.refreshTokenGrantRequest(
      as,
      client,
      clientAuth,
      first.refreshToken,
      {
        additionalParameters: { resource: audience },
        [oauth.allowInsecureRequests]: true,
      },
    );
    expect(replay.ok).toBe(false);
    const replayBody: unknown = await replay.json();
    expect(isErrorBody(replayBody) ? replayBody.error : '').toBe('invalid_grant');
    if (!rotated.refresh_token || !rotated.access_token) {
      throw new Error('rotated refresh token is missing');
    }

    await revokeUser(running, first.subject);
    const revoked = await oauth.refreshTokenGrantRequest(
      as,
      client,
      clientAuth,
      rotated.refresh_token,
      {
        additionalParameters: { resource: audience },
        [oauth.allowInsecureRequests]: true,
      },
    );
    expect(revoked.ok).toBe(false);
    await jwtVerify(rotated.access_token, jwks, { issuer: issuer.href, audience });

    const second = await passwordLogin({
      base,
      as,
      client,
      redirectUri,
      issuer: issuer.href,
      jwks,
    });
    const endUrl = new URL(`${base}/api/auth/oauth2/end-session`);
    endUrl.searchParams.set('id_token_hint', second.idToken);
    endUrl.searchParams.set('client_id', client.client_id);
    endUrl.searchParams.set('post_logout_redirect_uri', `${base}/signed-out`);
    const ended = await request(base, second.jar, endUrl);
    const endedBody: unknown = ended.headers.get('location')
      ? null
      : await ended.json().catch(() => null);
    const endedAt =
      ended.headers.get('location') ?? (isRedirectBody(endedBody) ? endedBody.url : '');
    expect(endedAt.startsWith(`${base}/signed-out`)).toBe(true);
    const session = await request(base, second.jar, new URL(`${base}/api/auth/get-session`));
    const sessionBody: unknown = await session.json();
    expect(sessionUser(sessionBody)).toBeNull();
  });

  async function oidc() {
    const issuer = new URL(`${base}/api/auth`);
    const as = await oauth
      .discoveryRequest(issuer, { [oauth.allowInsecureRequests]: true })
      .then((response) => oauth.processDiscoveryResponse(issuer, response));
    const client: oauth.Client = { client_id: 'loomtiq-web', token_endpoint_auth_method: 'none' };
    const jwksUri = as.jwks_uri;
    if (!jwksUri) {
      throw new Error('discovery document is missing jwks_uri');
    }
    return {
      base,
      as,
      client,
      redirectUri: `${base}/oidc-callback`,
      issuer: issuer.href,
      jwks: createRemoteJWKSet(new URL(jwksUri)),
    };
  }

  type OidcContext = Awaited<ReturnType<typeof oidc>>;

  const refreshWith = (context: OidcContext, refreshToken: string): Promise<Response> =>
    oauth.refreshTokenGrantRequest(context.as, context.client, oauth.None(), refreshToken, {
      additionalParameters: { resource: audience },
      [oauth.allowInsecureRequests]: true,
    });

  async function expectRefreshRefused(context: OidcContext, refreshToken: string): Promise<void> {
    const refused = await refreshWith(context, refreshToken);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: 'invalid_grant' });
  }

  /** The web app's sign-out: the browser goes to the end-session endpoint with the ID token. */
  async function endSession(signedIn: {
    jar: Map<string, string>;
    idToken: string;
  }): Promise<void> {
    const endUrl = new URL(`${base}/api/auth/oauth2/end-session`);
    endUrl.searchParams.set('id_token_hint', signedIn.idToken);
    endUrl.searchParams.set('client_id', 'loomtiq-web');
    endUrl.searchParams.set('post_logout_redirect_uri', `${base}/signed-out`);
    const answer = await request(base, signedIn.jar, endUrl);
    const body: unknown = answer.headers.get('location') ? null : await answer.json();
    const endedAt = answer.headers.get('location') ?? (isRedirectBody(body) ? body.url : '');
    expect(endedAt.startsWith(`${base}/signed-out`)).toBe(true);
  }

  /** Moves the end of the session named by the ID token into the past. */
  async function expireSession(idToken: string): Promise<string> {
    const { sid } = decodeJwt(idToken);
    if (typeof sid !== 'string') {
      throw new Error('The ID token names no session.');
    }
    const expired = await running.db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(session.id, sid))
      .returning({ id: session.id });
    expect(expired).toHaveLength(1);
    return sid;
  }

  const sessionRows = (id: string) =>
    running.db.select({ id: session.id }).from(session).where(eq(session.id, id));

  it('#969 TC1 TC2 TC3 signing out of the web app ends its own refresh token and no other', async () => {
    const context = await oidc();
    const signedOut = await passwordLogin(context);
    const other = await passwordLogin(context);

    await endSession(signedOut);

    await expectRefreshRefused(context, signedOut.refreshToken);
    // After the refused refresh, so that a refusal that ends the whole family would show here.
    expect((await refreshWith(context, other.refreshToken)).status).toBe(200);
  });

  it('#969 TC3 signing out ends the refresh token when the session has already expired', async () => {
    const context = await oidc();
    const signedIn = await passwordLogin(context);
    await expireSession(signedIn.idToken);

    await endSession(signedIn);

    await expectRefreshRefused(context, signedIn.refreshToken);
  });

  it('#969 #976 TC2 a session that only expired stays with its refresh token, which goes on working', async () => {
    const context = await oidc();
    const signedIn = await passwordLogin(context);
    const sessionId = await expireSession(signedIn.idToken);

    // Better Auth would clear the expired session away when the browser comes back with its cookie.
    const answer = await request(base, signedIn.jar, new URL(`${base}/api/auth/get-session`));
    expect(answer.status).toBe(200);
    expect(sessionUser(await answer.json())).toBeNull();
    expect(await sessionRows(sessionId)).toHaveLength(1);

    expect((await refreshWith(context, signedIn.refreshToken)).status).toBe(200);
  });

  async function nativeOidc() {
    const context = await oidc();
    return {
      ...context,
      client: {
        client_id: nativeClientId,
        token_endpoint_auth_method: 'none',
      },
      redirectUri: nativeRedirectUri,
    };
  }

  function iam(): Iam {
    return { auth: running.auth, db: running.db };
  }

  async function demoOrganizationId(): Promise<string> {
    const rows = await running.db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.slug, 'demo'));
    const id = rows[0]?.id;
    if (!id) {
      throw new Error('the demo organisation is missing');
    }
    return id;
  }

  const deskCheck = () => ({
    checkedBy: 'Desk Dev',
    method: 'ID card seen',
    checkedAt: new Date(),
  });

  it('issues a temporary password that is stored only as a hash and needs the identity check', async () => {
    const organizationId = await demoOrganizationId();
    const code = `T-${createdUserStamp()}`;
    for (const identityCheck of [
      { ...deskCheck(), checkedBy: ' ' },
      { ...deskCheck(), method: '' },
      { ...deskCheck(), checkedAt: new Date(Date.now() + 3_600_000) },
      { ...deskCheck(), checkedAt: new Date(Number.NaN) },
    ]) {
      await expect(
        createLogin(iam(), { organizationId, loginId: code, name: 'Ada', identityCheck }),
      ).rejects.toMatchObject({ code: 'identity-check-missing' });
    }
    expect(await running.db.select().from(login).where(eq(login.loginId, code))).toEqual([]);

    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    expect(created.temporaryPassword).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){2}$/);
    expect(created.temporaryPassword).not.toBe(code);
    expect(created.expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);
    expect(created.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);

    const accounts = await running.db
      .select()
      .from(account)
      .where(eq(account.userId, created.userId));
    const stored = accounts[0]?.password ?? '';
    expect(stored.length).toBeGreaterThan(20);
    expect(stored).not.toContain(created.temporaryPassword);
    const loginRows = await running.db.select().from(login).where(eq(login.userId, created.userId));
    expect(JSON.stringify(loginRows)).not.toContain(created.temporaryPassword);
    expect(loginRows[0]?.mustChange).toBe(true);

    await expect(
      createLogin(iam(), {
        organizationId,
        loginId: code.toLowerCase(),
        name: 'Impostor',
        identityCheck: deskCheck(),
      }),
    ).rejects.toMatchObject({ code: 'login-taken' });
    await expect(
      createLogin(iam(), {
        organizationId: '00000000-0000-4000-8000-000000000000',
        loginId: 'nobody',
        name: 'Nobody',
        identityCheck: deskCheck(),
      }),
    ).rejects.toMatchObject({ code: 'organisation-missing' });
    await expect(
      issueTemporaryPassword(iam(), {
        userId: created.userId,
        identityCheck: { ...deskCheck(), method: ' ' },
      }),
    ).rejects.toMatchObject({ code: 'identity-check-missing' });
    await expect(
      issueTemporaryPassword(iam(), {
        userId: '00000000-0000-4000-8000-000000000000',
        identityCheck: deskCheck(),
      }),
    ).rejects.toMatchObject({ code: 'user-missing' });
    await updateLogin(iam(), { userId: created.userId, name: 'Ada Lovelace' });
    const ctx = await running.auth.$context;
    expect((await ctx.internalAdapter.findUserById(created.userId))?.name).toBe('Ada Lovelace');
    await expect(
      updateLogin(iam(), { userId: '00000000-0000-4000-8000-000000000000', name: 'Nobody' }),
    ).rejects.toMatchObject({ code: 'user-missing' });
    // The refused calls left the issued password alone.
    const intact = await signIn(base, code, created.temporaryPassword);
    expect(intact.status).toBe(200);
  });

  it('lets a temporary password sign in once, forces the change, and refuses its reuse', async () => {
    const organizationId = await demoOrganizationId();
    const code = `U-${createdUserStamp()}`;
    const first = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });

    const forced = await signIn(base, code, first.temporaryPassword);
    expect(forced.status).toBe(200);
    expect(forced.body).toMatchObject({ mustChangePassword: true });
    expect(hasSession(forced)).toBe(false);
    const ticket = isChangeBody(forced.body) ? forced.body.changeTicket : '';
    expect(ticket.length).toBeGreaterThan(20);

    // One sign-in only: the same temporary password is dead now.
    const again = await signIn(base, code, first.temporaryPassword);
    expect(again.status).toBe(401);
    expect(hasSession(again)).toBe(false);

    // The change step refuses the temporary password, a short one, and an unknown ticket.
    const reused = await changePassword(base, ticket, first.temporaryPassword);
    expect(reused.status).toBe(400);
    expect(reused.body).toMatchObject({ code: 'PASSWORD_REUSED' });
    const short = await changePassword(base, ticket, 'short');
    expect(short.status).toBe(400);
    expect(short.body).toMatchObject({ code: 'PASSWORD_TOO_SHORT' });
    const forged = await changePassword(base, 'not-a-ticket', 'a-fine-new-password');
    expect(forged.status).toBe(401);
    for (const refused of [reused, short, forged]) {
      expect(hasSession(refused)).toBe(false);
    }

    // The typo did not cost the ticket. The good password completes the sign-in once.
    const done = await changePassword(base, ticket, 'a-fine-new-password');
    expect(done.status).toBe(200);
    expect(hasSession(done)).toBe(true);
    const replay = await changePassword(base, ticket, 'another-new-password');
    expect(replay.status).toBe(401);

    expect((await signIn(base, code, 'a-fine-new-password')).body).toMatchObject({
      redirect: false,
    });
    expect((await signIn(base, code, first.temporaryPassword)).status).toBe(401);
    const rows = await running.db.select().from(login).where(eq(login.userId, first.userId));
    expect(rows[0]).toMatchObject({ mustChange: false, temporaryExpiresAt: null });
  });

  it('completes the oidc flow only after the new password is set, and a reset ends sessions', async () => {
    const organizationId = await demoOrganizationId();
    const code = `V-${createdUserStamp()}`;
    const context = await oidc();
    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    // No new password supplied: the helper stops at the change step and fails.
    await expect(
      passwordLogin({ ...context, employeeCode: code, password: created.temporaryPassword }),
    ).rejects.toThrow(/sign-in failed/);

    const reset = await issueTemporaryPassword(iam(), {
      userId: created.userId,
      identityCheck: deskCheck(),
    });
    expect(reset.temporaryPassword).not.toBe(created.temporaryPassword);
    // The first temporary password is replaced, not kept beside the new one.
    expect((await signIn(base, code, created.temporaryPassword)).status).toBe(401);

    const tokens = await passwordLogin({
      ...context,
      employeeCode: code,
      password: reset.temporaryPassword,
      newPassword: 'ada-chosen-password',
    });
    expect(tokens.subject).toBe(created.userId);
    expect(tokens.tenantId).toBe(organizationId);

    const next = await issueTemporaryPassword(iam(), {
      userId: created.userId,
      identityCheck: deskCheck(),
    });
    expect(next.temporaryPassword).not.toBe(reset.temporaryPassword);
    const refreshed = await oauth.refreshTokenGrantRequest(
      context.as,
      context.client,
      oauth.None(),
      tokens.refreshToken,
      { additionalParameters: { resource: audience }, [oauth.allowInsecureRequests]: true },
    );
    expect(refreshed.ok).toBe(false);
    expect((await signIn(base, code, 'ada-chosen-password')).status).toBe(401);
  });

  // auth_time has whole-second precision: two values are more than one second apart only after over 2 s.
  const WHOLE_SECOND_AUTH_TIME_GAP_MS = 2100;

  it('asks for the password again with prompt=login, and a code from a held session says so in auth_time', async () => {
    const context = await oidc();
    const before = Math.floor(Date.now() / 1000);
    const first = await passwordLogin(context);
    // The ID token carries the time the person typed the password: the product checks it.
    const firstTime = decodeJwt(first.idToken).auth_time;
    expect(typeof firstTime).toBe('number');
    expect(firstTime as number).toBeGreaterThanOrEqual(before - 5);

    const verifier = oauth.generateRandomCodeVerifier();
    const challenge = await oauth.calculatePKCECodeChallenge(verifier);
    const start = (prompt: boolean): URL => {
      const url = new URL(context.as.authorization_endpoint ?? '');
      url.searchParams.set('client_id', context.client.client_id);
      url.searchParams.set('redirect_uri', context.redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid offline_access');
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('state', 'again');
      url.searchParams.set('nonce', 'again');
      url.searchParams.set('resource', audience);
      if (prompt) {
        url.searchParams.set('prompt', 'login');
      }
      return url;
    };
    const stop = (url: URL): boolean =>
      url.pathname === '/sign-in' || url.href.startsWith(context.redirectUri);
    // The same browser, with IAM's own session cookie still in its jar.
    const asked = await followUntil(context.base, new Map(first.jar), start(true), stop);
    expect(asked.pathname).toBe('/sign-in');

    // Without the prompt (a person deleted it from the address) IAM answers from its session at once.
    await new Promise((resolve) => setTimeout(resolve, WHOLE_SECOND_AUTH_TIME_GAP_MS));
    const silentStart = Math.floor(Date.now() / 1000);
    const silent = await followUntil(context.base, new Map(first.jar), start(false), stop);
    expect(silent.href.startsWith(context.redirectUri)).toBe(true);
    const params = oauth.validateAuthResponse(
      context.as,
      context.client,
      silent.searchParams,
      'again',
    );
    const exchanged = await oauth.authorizationCodeGrantRequest(
      context.as,
      context.client,
      oauth.None(),
      params,
      context.redirectUri,
      verifier,
      { additionalParameters: { resource: audience }, [oauth.allowInsecureRequests]: true },
    );
    const tokens = await oauth.processAuthorizationCodeResponse(
      context.as,
      context.client,
      exchanged,
      { expectedNonce: 'again' },
    );
    // Its auth_time is the earlier sign-in, before this request began. That is what the product refuses.
    const silentTime = decodeJwt(tokens.id_token ?? '').auth_time;
    expect(typeof silentTime).toBe('number');
    expect(silentTime as number).toBeLessThan(silentStart - 1);
  });

  it('refuses an expired temporary password the same way as a wrong one', async () => {
    const organizationId = await demoOrganizationId();
    const code = `W-${createdUserStamp()}`;
    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    await running.db
      .update(login)
      .set({ temporaryExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(login.userId, created.userId));
    const expired = await signIn(base, code, created.temporaryPassword);
    const wrong = await signIn(base, code, 'not-the-password');
    const unknown = await signIn(base, `nobody-${code}`, 'not-the-password');
    expect(expired.status).toBe(401);
    expect(expired.body).toEqual(wrong.body);
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
    expect(hasSession(expired)).toBe(false);
  });

  it('refuses a disabled login after the correct password, and a wrong password stays generic', async () => {
    const organizationId = await demoOrganizationId();
    const code = `D-${createdUserStamp()}`;
    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    const done = await completeChange(base, code, created.temporaryPassword, 'ada-chosen-password');
    expect(hasSession(done)).toBe(true);
    expect(await findLoginUserId(iam(), { organizationId, loginId: code.toLowerCase() })).toBe(
      created.userId,
    );
    expect(await findLoginUserId(iam(), { organizationId, loginId: `none-${code}` })).toBeNull();

    await disableLogin(iam(), created.userId);
    await disableLogin(iam(), created.userId);
    const refused = await signIn(base, code, 'ada-chosen-password');
    const wrong = await signIn(base, code, 'not-the-password');
    const unknown = await signIn(base, `nobody-${code}`, 'not-the-password');
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: 'ACCESS_NOT_ACTIVE' });
    expect(hasSession(refused)).toBe(false);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);

    await enableLogin(iam(), created.userId);
    expect((await signIn(base, code, 'ada-chosen-password')).status).toBe(200);
    await expect(enableLogin(iam(), '00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({
      code: 'user-missing',
    });
  });

  it('keeps the same employee code apart on two customers hosts', async () => {
    const demoId = await demoOrganizationId();
    const stamp = createdUserStamp();
    const other = await running.auth.$context.then((ctx) =>
      ctx.adapter.create<{ id: string }>({
        model: 'organization',
        data: { name: 'Other', slug: `other-${stamp}`, createdAt: new Date() },
      }),
    );
    // The database outlives a run, and a host belongs to one customer: free it from the last run.
    await running.db.delete(organizationHost).where(eq(organizationHost.host, 'localhost'));
    await addOrganizationHost(running.db, other.id, 'localhost');
    await expect(addOrganizationHost(running.db, demoId, 'localhost')).rejects.toThrow(
      /another customer/,
    );
    const code = `SHARED-${stamp}`;
    const demoUser = await createLogin(iam(), {
      organizationId: demoId,
      loginId: code,
      name: 'Demo Ada',
      identityCheck: deskCheck(),
    });
    const otherUser = await createLogin(iam(), {
      organizationId: other.id,
      loginId: code.toLowerCase(),
      name: 'Other Ada',
      identityCheck: deskCheck(),
    });
    expect(otherUser.userId).not.toBe(demoUser.userId);
    expect(otherUser.temporaryPassword).not.toBe(demoUser.temporaryPassword);

    const demoBase = base;
    const otherBase = base.replace('127.0.0.1', 'localhost');
    // Each host takes only its own customer's password for that code.
    expect((await signIn(demoBase, code, otherUser.temporaryPassword)).status).toBe(401);
    expect((await signIn(otherBase, code, demoUser.temporaryPassword)).status).toBe(401);
    const demoDone = await completeChange(
      demoBase,
      code,
      demoUser.temporaryPassword,
      'demo-new-password',
    );
    const otherDone = await completeChange(
      otherBase,
      code,
      otherUser.temporaryPassword,
      'other-new-password',
    );
    expect(demoDone.body).toMatchObject({ user: { id: demoUser.userId } });
    expect(otherDone.body).toMatchObject({ user: { id: otherUser.userId } });
    expect((await signIn(demoBase, code, 'other-new-password')).status).toBe(401);
    expect((await signIn(otherBase, code, 'demo-new-password')).status).toBe(401);
    expect((await signIn(demoBase, code, 'demo-new-password')).status).toBe(200);
    expect((await signIn(otherBase, code, 'other-new-password')).status).toBe(200);

    const rows = await running.db
      .select()
      .from(login)
      .where(eq(login.loginKey, code.toLowerCase()));
    expect(rows.map((row) => row.organizationId).sort()).toEqual([demoId, other.id].sort());
  });

  /** The login row and the stored credential hash, to compare before and after a failed write. */
  async function credentialState(userId: string) {
    const logins = await running.db.select().from(login).where(eq(login.userId, userId));
    const accounts = await running.db
      .select({ password: account.password })
      .from(account)
      .where(eq(account.userId, userId));
    return { login: logins[0], passwords: accounts.map((row) => row.password) };
  }

  /**
   * Runs IAM transactions for real, but makes the first `method` call on `table` inside one of
   * them throw, so the statements before it have run when that transaction fails. Transactions
   * that do not write to `table` that way, such as ending the sessions first, are left alone.
   */
  function failInsideTransaction(
    method: 'update' | 'delete',
    table: typeof account | typeof verification,
  ) {
    const realTransaction = running.db.transaction.bind(running.db);
    let reached = false;
    const spy = vi.spyOn(running.db, 'transaction').mockImplementation(((
      work: (tx: object) => Promise<unknown>,
    ) =>
      realTransaction(async (tx) => {
        const original = tx[method].bind(tx) as (...args: unknown[]) => unknown;
        vi.spyOn(tx, method).mockImplementation(((...args: unknown[]) => {
          if (!reached && args[0] === table) {
            reached = true;
            throw new Error('disk full');
          }
          return original(...args);
        }) as never);
        return work(tx);
      })) as never);
    return { reached: () => reached, restore: () => spy.mockRestore() };
  }

  /** A user with a temporary password used at sign-in: the change ticket is outstanding. */
  async function withOutstandingTicket(prefix: string) {
    const organizationId = await demoOrganizationId();
    const code = `${prefix}-${createdUserStamp()}`;
    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    const forced = await signIn(base, code, created.temporaryPassword);
    if (!isChangeBody(forced.body)) {
      throw new Error('no change ticket');
    }
    return { code, created, forced, ticket: forced.body.changeTicket };
  }

  it('names the fix when a development user has no login row', async () => {
    const organizationId = await demoOrganizationId();
    const code = `L-${createdUserStamp()}`;
    const context = await oidc();
    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    const tokens = await passwordLogin({
      ...context,
      employeeCode: code,
      password: created.temporaryPassword,
      newPassword: 'ada-chosen-password',
    });
    // A user made before sign-in by employee code has no login row.
    await running.db.delete(login).where(eq(login.userId, created.userId));
    const refreshed = await oauth.refreshTokenGrantRequest(
      context.as,
      context.client,
      oauth.None(),
      tokens.refreshToken,
      { additionalParameters: { resource: audience }, [oauth.allowInsecureRequests]: true },
    );
    expect(refreshed.status).toBe(500);
    expect(await refreshed.text()).toContain('has no login ID');
  });

  it('refuses a change ticket after a reset, and after a revoke', async () => {
    const afterReset = await withOutstandingTicket('X');
    const reset = await issueTemporaryPassword(iam(), {
      userId: afterReset.created.userId,
      identityCheck: deskCheck(),
    });
    const stale = await changePassword(base, afterReset.ticket, 'a-fine-new-password');
    expect(stale.status).toBe(401);
    expect(hasSession(stale)).toBe(false);
    // The reset password is still pending: the stale ticket changed nothing.
    const rows = await running.db
      .select()
      .from(login)
      .where(eq(login.userId, afterReset.created.userId));
    expect(rows[0]).toMatchObject({ mustChange: true, temporaryConsumedAt: null });
    expect((await signIn(base, afterReset.code, reset.temporaryPassword)).body).toMatchObject({
      mustChangePassword: true,
    });

    const afterRevoke = await withOutstandingTicket('Y');
    await revokeUser(running, afterRevoke.created.userId);
    const revoked = await changePassword(base, afterRevoke.ticket, 'a-fine-new-password');
    expect(revoked.status).toBe(401);
    expect(hasSession(revoked)).toBe(false);
    expect((await signIn(base, afterRevoke.code, 'a-fine-new-password')).status).toBe(401);
  });

  it('leaves everything as it was when the change fails part way', async () => {
    const pending = await withOutstandingTicket('Z');
    const before = await credentialState(pending.created.userId);
    // Both updates run, then the ticket delete fails: the rollback must undo them.
    const failure = failInsideTransaction('delete', verification);
    try {
      const failed = await changePassword(base, pending.ticket, 'a-fine-new-password');
      expect(failed.status).toBe(500);
      expect(hasSession(failed)).toBe(false);
      expect(failure.reached()).toBe(true);
    } finally {
      failure.restore();
    }
    expect(await credentialState(pending.created.userId)).toEqual(before);
    expect(before.login?.mustChange).toBe(true);
    // The temporary password did not turn into a permanent one, and the new one was not stored.
    expect((await signIn(base, pending.code, 'a-fine-new-password')).status).toBe(401);
    expect((await signIn(base, pending.code, pending.created.temporaryPassword)).status).toBe(401);
    // The ticket survived the rollback, so the change still goes through.
    const retried = await changePassword(base, pending.ticket, 'a-fine-new-password');
    expect(retried.status).toBe(200);
    expect(hasSession(retried)).toBe(true);
    expect((await signIn(base, pending.code, 'a-fine-new-password')).status).toBe(200);
  });

  it('refuses a change from another customers host', async () => {
    const pending = await withOutstandingTicket('H');
    const elsewhere = await rawCall(
      base,
      'stranger.example.com',
      'POST',
      '/api/auth/sign-in/change-password',
      { changeTicket: pending.ticket, newPassword: 'a-fine-new-password' },
      base,
    );
    expect(elsewhere.status).toBe(401);
    expect(hasSession(elsewhere)).toBe(false);
    const done = await changePassword(base, pending.ticket, 'a-fine-new-password');
    expect(done.status).toBe(200);
  });

  it('ends sessions before a reset writes anything, and a failed write changes nothing', async () => {
    const organizationId = await demoOrganizationId();
    const code = `R-${createdUserStamp()}`;
    const context = await oidc();
    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    const tokens = await passwordLogin({
      ...context,
      employeeCode: code,
      password: created.temporaryPassword,
      newPassword: 'ada-chosen-password',
    });
    const before = await credentialState(created.userId);
    // The must-change flag and expiry are written, then the hash update fails: both roll back.
    const failure = failInsideTransaction('update', account);
    try {
      await expect(
        issueTemporaryPassword(iam(), { userId: created.userId, identityCheck: deskCheck() }),
      ).rejects.toThrow('disk full');
      expect(failure.reached()).toBe(true);
    } finally {
      failure.restore();
    }
    expect(await credentialState(created.userId)).toEqual(before);
    // The sessions and tokens are gone even though the reset failed.
    const refreshed = await oauth.refreshTokenGrantRequest(
      context.as,
      context.client,
      oauth.None(),
      tokens.refreshToken,
      { additionalParameters: { resource: audience }, [oauth.allowInsecureRequests]: true },
    );
    expect(refreshed.ok).toBe(false);
    // The old password is still the old, permanent password; it did not become a temporary one.
    const rows = await running.db.select().from(login).where(eq(login.userId, created.userId));
    expect(rows[0]).toMatchObject({ mustChange: false, temporaryExpiresAt: null });
    const again = await signIn(base, code, 'ada-chosen-password');
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ redirect: false });
  });

  it('leaves no login behind when a later step of createLogin fails', async () => {
    const organizationId = await demoOrganizationId();
    const code = `O-${createdUserStamp()}`;
    const ctx = await running.auth.$context;
    const original = ctx.adapter.create.bind(ctx.adapter);
    const spy = vi
      .spyOn(ctx.adapter, 'create')
      .mockImplementation(((args: { model: string }) =>
        args.model === 'member'
          ? Promise.reject(new Error('member insert failed'))
          : original(args as never)) as never);
    try {
      await expect(
        createLogin(iam(), {
          organizationId,
          loginId: code,
          name: 'Ada',
          identityCheck: deskCheck(),
        }),
      ).rejects.toThrow('member insert failed');
    } finally {
      spy.mockRestore();
    }
    expect(
      await running.db.select().from(login).where(eq(login.loginKey, code.toLowerCase())),
    ).toEqual([]);
    const retried = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Ada',
      identityCheck: deskCheck(),
    });
    expect(retried.userId).toBeTruthy();
  });

  it('marks the responses that carry a ticket or a session as not cacheable', async () => {
    const pending = await withOutstandingTicket('C');
    expect(pending.forced.cacheControl).toBe('no-store');
    const done = await changePassword(base, pending.ticket, 'a-fine-new-password');
    expect(done.cacheControl).toBe('no-store');
    const plain = await signIn(base, pending.code, 'a-fine-new-password');
    expect(plain.cacheControl).toBe('no-store');
    // Better Auth's own routes return the session token too.
    const cookie = plain.setCookie.map((value) => value.split(';', 1)[0] ?? '').join('; ');
    const current = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } });
    expect(current.status).toBe(200);
    expect(await current.text()).toContain('token');
    expect(current.headers.get('cache-control')).toBe('no-store');
  });

  it('carries "Keep me logged in" from the sign-in to the ID token of that session only', async () => {
    const flow = await oidc();
    const ticked = await passwordLogin({ ...flow, keepSignedIn: true });
    expect(decodeJwt(ticked.idToken)).toMatchObject({ keep_signed_in: true });
    // The choice is the session's: the next sign-in without a tick says false, whatever the last one said.
    const plain = await passwordLogin({ ...flow });
    expect(decodeJwt(plain.idToken)).toMatchObject({ keep_signed_in: false });
    const unticked = await passwordLogin({ ...flow, keepSignedIn: false });
    expect(decodeJwt(unticked.idToken)).toMatchObject({ keep_signed_in: false });
    // Not a claim of the access token, which the product reads for identity only.
    expect(decodeJwt(ticked.accessToken)).not.toHaveProperty('keep_signed_in');
    const rows = await running.db
      .select({ keep: session.keepSignedIn })
      .from(session)
      .where(eq(session.userId, ticked.subject));
    expect(rows.some((row) => row.keep)).toBe(true);
    expect(rows.some((row) => !row.keep)).toBe(true);
  });

  it('carries the tick through the forced password change', async () => {
    const organizationId = await demoOrganizationId();
    const code = `K-${createdUserStamp()}`;
    const created = await createLogin(iam(), {
      organizationId,
      loginId: code,
      name: 'Kay',
      identityCheck: deskCheck(),
    });
    const tokens = await passwordLogin({
      ...(await oidc()),
      employeeCode: code,
      password: created.temporaryPassword,
      newPassword: 'a-fine-new-password',
      keepSignedIn: true,
    });
    expect(decodeJwt(tokens.idToken)).toMatchObject({ keep_signed_in: true });
  });

  it('refuses an unknown host without saying why, and keeps email sign-in off', async () => {
    const stranger = 'stranger.example.com';
    const page = await rawCall(base, stranger, 'GET', '/sign-in');
    expect(page.status).toBe(404);
    expect(page.body).toEqual({ error: 'not_found' });
    expect((await rawCall(base, 'unknown.localhost:3100', 'GET', '/sign-in')).status).toBe(404);
    expect((await rawCall(base, '127.0.0.1', 'GET', '/sign-in')).status).toBe(200);
    expect((await rawCall(base, stranger, 'GET', '/health')).status).toBe(200);

    const unknownHost = await rawCall(
      base,
      stranger,
      'POST',
      '/api/auth/sign-in/employee-code',
      {
        employeeCode: seedCode,
        password: 'seed-password',
      },
      base,
    );
    const wrongPassword = await signIn(base, seedCode, 'wrong-password');
    expect(unknownHost.status).toBe(401);
    expect(unknownHost.body).toEqual(wrongPassword.body);
    expect(hasSession(unknownHost)).toBe(false);

    const email = await rawCall(base, '127.0.0.1', 'POST', '/api/auth/sign-in/email', {
      email: 'seed@example.com',
      password: 'seed-password',
    });
    expect(email.status).toBe(404);
  });

  it('F04 TC4 a code and PKCE with the API audience issues an access token and a refresh token', async () => {
    const tokens = await passwordLogin(await nativeOidc());
    expect(tokens.accessToken.split('.').length).toBe(3);
    expect(tokens.refreshToken.length > 0).toBe(true);
  });

  it('F04 TC5 an exchange without a code verifier is refused', async () => {
    const context = await nativeOidc();
    const signedIn = await passwordLogin(context);
    const codeChallenge = await oauth.calculatePKCECodeChallenge(
      oauth.generateRandomCodeVerifier(),
    );
    const state = oauth.generateRandomState();
    const authorizationEndpoint = context.as.authorization_endpoint;
    if (!authorizationEndpoint) {
      throw new Error('discovery document is missing authorization_endpoint');
    }
    const authorizationUrl = new URL(authorizationEndpoint);
    authorizationUrl.searchParams.set('client_id', context.client.client_id);
    authorizationUrl.searchParams.set('redirect_uri', context.redirectUri);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('scope', 'openid offline_access');
    authorizationUrl.searchParams.set('code_challenge', codeChallenge);
    authorizationUrl.searchParams.set('code_challenge_method', 'S256');
    authorizationUrl.searchParams.set('state', state);
    authorizationUrl.searchParams.set('resource', audience);
    const callback = await followUntil(
      context.base,
      new Map(signedIn.jar),
      authorizationUrl,
      (url) => url.pathname === '/sign-in' || url.href.startsWith(context.redirectUri),
    );
    expect(callback.href.startsWith(context.redirectUri)).toBe(true);
    const callbackParams = oauth.validateAuthResponse(
      context.as,
      context.client,
      callback.searchParams,
      state,
    );
    const exchanged = await oauth.authorizationCodeGrantRequest(
      context.as,
      context.client,
      oauth.None(),
      callbackParams,
      context.redirectUri,
      oauth.nopkce,
      { additionalParameters: { resource: audience }, [oauth.allowInsecureRequests]: true },
    );
    expect(exchanged.ok).toBe(false);
    const body: unknown = await exchanged.json();
    expect(isErrorBody(body) ? body.error : '').toBe('invalid_request');
  });

  it('F04 TC6 a refresh returns a new refresh token and the old one, sent again at once, returns the same one', async () => {
    const context = await nativeOidc();
    const tokens = await passwordLogin(context);
    const refreshed = await oauth.refreshTokenGrantRequest(
      context.as,
      context.client,
      oauth.None(),
      tokens.refreshToken,
      { additionalParameters: { resource: audience }, [oauth.allowInsecureRequests]: true },
    );
    const rotated = await oauth.processRefreshTokenResponse(context.as, context.client, refreshed);
    if (!rotated.refresh_token || !rotated.access_token) {
      throw new Error('refresh did not return an access token and a refresh token');
    }
    expect(rotated.access_token.split('.').length).toBe(3);
    expect(rotated.refresh_token === tokens.refreshToken).toBe(false);
    const replay = await oauth.refreshTokenGrantRequest(
      context.as,
      context.client,
      oauth.None(),
      tokens.refreshToken,
      { additionalParameters: { resource: audience }, [oauth.allowInsecureRequests]: true },
    );
    // The answer to a refresh can be lost; `refresh-grace.integration.spec.ts` covers the window.
    const repeated = await oauth.processRefreshTokenResponse(context.as, context.client, replay);
    expect(repeated.refresh_token).toBe(rotated.refresh_token);
  });

  it('F04 TC7 an unregistered redirect is refused', async () => {
    const context = await nativeOidc();
    const authorizationEndpoint = context.as.authorization_endpoint;
    if (!authorizationEndpoint) {
      throw new Error('discovery document is missing authorization_endpoint');
    }
    const codeChallenge = await oauth.calculatePKCECodeChallenge(
      oauth.generateRandomCodeVerifier(),
    );
    const authorizationUrl = new URL(authorizationEndpoint);
    authorizationUrl.searchParams.set('client_id', nativeClientId);
    authorizationUrl.searchParams.set('redirect_uri', unregisteredNativeRedirectUri);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('scope', 'openid');
    authorizationUrl.searchParams.set('code_challenge', codeChallenge);
    authorizationUrl.searchParams.set('code_challenge_method', 'S256');
    authorizationUrl.searchParams.set('state', 'unregistered');
    // No session. The provider checks the redirect before it sends the browser
    // to sign-in. A navigation is required: Node fetch sets sec-fetch-mode: cors,
    // and the provider then returns JSON with an empty Location.
    const location = await navigationLocation(authorizationUrl);
    expect(location.startsWith(unregisteredNativeRedirectUri)).toBe(false);
    expect(location.includes('invalid_redirect')).toBe(true);
    expect(location.includes('code=')).toBe(false);
  });

  it('F04 TC8 the web client still issues an access token and a refresh token', async () => {
    const tokens = await passwordLogin(await oidc());
    expect(tokens.accessToken.split('.').length).toBe(3);
    expect(tokens.refreshToken.length > 0).toBe(true);
  });

  it('F04 TC9 after the native id is cleared the old client cannot start an authorization', async () => {
    const port = await freePort();
    const nextBase = `http://127.0.0.1:${port}`;
    // A fresh server. The provider caches a trusted client in memory, so the
    // server already running would keep the enabled copy after the row changes.
    const cleared = await startIam({
      ...running.env,
      IAM_PORT: port,
      IAM_BASE_URL: nextBase,
      nativeClient: null,
    });
    try {
      const codeChallenge = await oauth.calculatePKCECodeChallenge(
        oauth.generateRandomCodeVerifier(),
      );
      const authorizationUrl = new URL(`${nextBase}/api/auth/oauth2/authorize`);
      authorizationUrl.searchParams.set('client_id', nativeClientId);
      authorizationUrl.searchParams.set('redirect_uri', nativeRedirectUri);
      authorizationUrl.searchParams.set('response_type', 'code');
      authorizationUrl.searchParams.set('scope', 'openid');
      authorizationUrl.searchParams.set('code_challenge', codeChallenge);
      authorizationUrl.searchParams.set('code_challenge_method', 'S256');
      authorizationUrl.searchParams.set('state', 'cleared-native');
      const location = await navigationLocation(authorizationUrl);
      expect(location.startsWith(nativeRedirectUri)).toBe(false);
      expect(location.includes('client_disabled')).toBe(true);
      expect(location.includes('code=')).toBe(false);
    } finally {
      await cleared.close();
      await ensureNativeClient(running.auth, running.env);
    }
  });
});

function createdUserStamp(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function passwordLogin(input: {
  base: string;
  as: oauth.AuthorizationServer;
  client: oauth.Client;
  redirectUri: string;
  issuer: string;
  jwks: ReturnType<typeof createRemoteJWKSet>;
  employeeCode?: string;
  password?: string;
  newPassword?: string;
  keepSignedIn?: boolean;
}): Promise<{
  jar: Map<string, string>;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  subject: string;
  tenantId: string;
}> {
  const codeVerifier = oauth.generateRandomCodeVerifier();
  const codeChallenge = await oauth.calculatePKCECodeChallenge(codeVerifier);
  const state = oauth.generateRandomState();
  const nonce = oauth.generateRandomNonce();
  const authorizationEndpoint = input.as.authorization_endpoint;
  if (!authorizationEndpoint) {
    throw new Error('discovery document is missing authorization_endpoint');
  }
  const authorizationUrl = new URL(authorizationEndpoint);
  authorizationUrl.searchParams.set('client_id', input.client.client_id);
  authorizationUrl.searchParams.set('redirect_uri', input.redirectUri);
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('scope', 'openid offline_access');
  authorizationUrl.searchParams.set('code_challenge', codeChallenge);
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('nonce', nonce);
  authorizationUrl.searchParams.set('resource', audience);
  // As the product's own authorize request does: IAM must ask for the password every time.
  authorizationUrl.searchParams.set('prompt', 'login');
  const jar = new Map<string, string>();
  const loginRedirect = await followUntil(input.base, jar, authorizationUrl, (url) => {
    return url.pathname === '/sign-in';
  });
  const oauthQuery = loginRedirect.search.startsWith('?')
    ? loginRedirect.search.slice(1)
    : loginRedirect.search;
  const post = (path: string, body: Record<string, unknown>): Promise<Response> =>
    fetch(`${input.base}/api/auth/sign-in/${path}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        origin: input.base,
        referer: `${input.base}/sign-in`,
      },
      body: JSON.stringify({ ...body, oauth_query: oauthQuery }),
    });
  let signIn = await post('employee-code', {
    employeeCode: input.employeeCode ?? seedCode,
    password: input.password ?? 'seed-password',
    ...(input.keepSignedIn === undefined ? {} : { keepSignedIn: input.keepSignedIn }),
  });
  storeCookies(jar, signIn);
  let signInBody: unknown = await signIn.json();
  if (signIn.ok && isChangeBody(signInBody) && input.newPassword) {
    signIn = await post('change-password', {
      changeTicket: signInBody.changeTicket,
      newPassword: input.newPassword,
      ...(input.keepSignedIn === undefined ? {} : { keepSignedIn: input.keepSignedIn }),
    });
    storeCookies(jar, signIn);
    signInBody = await signIn.json();
  }
  if (!signIn.ok || !isRedirectBody(signInBody)) {
    throw new Error(`sign-in failed ${signIn.status} ${JSON.stringify(signInBody)}`);
  }
  const callback = await followUntil(input.base, jar, new URL(signInBody.url, input.base), (url) =>
    url.href.startsWith(input.redirectUri),
  );
  const callbackParams = oauth.validateAuthResponse(
    input.as,
    input.client,
    callback.searchParams,
    state,
  );
  const tokenResponse = await oauth.authorizationCodeGrantRequest(
    input.as,
    input.client,
    oauth.None(),
    callbackParams,
    input.redirectUri,
    codeVerifier,
    {
      additionalParameters: { resource: audience },
      [oauth.allowInsecureRequests]: true,
    },
  );
  const tokens = await oauth.processAuthorizationCodeResponse(
    input.as,
    input.client,
    tokenResponse,
    {
      expectedNonce: nonce,
    },
  );
  const verified = await jwtVerify(tokens.access_token, input.jwks, {
    issuer: input.issuer,
    audience,
  });
  const subject = verified.payload.sub;
  const tenantId = verified.payload.tenant_id;
  if (!subject || typeof tenantId !== 'string' || !tokens.refresh_token || !tokens.id_token) {
    throw new Error('token response is missing sub, tenant_id, refresh_token, or id_token');
  }
  for (const claim of forbiddenClaims) {
    expect(verified.payload).not.toHaveProperty(claim);
  }
  // The api identifies the user by this claim. The placeholder email never reaches the token.
  expect(verified.payload.login_id).toBe(input.employeeCode ?? seedCode);
  expect(verified.payload).not.toHaveProperty('email');
  return {
    jar,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    idToken: tokens.id_token,
    subject,
    tenantId,
  };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

function storeCookies(jar: Map<string, string>, response: Response): void {
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0] ?? '';
    const separator = pair.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    jar.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
  }
}

function cookieHeader(jar: Map<string, string>): string {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

async function request(base: string, jar: Map<string, string>, url: URL): Promise<Response> {
  const headers = new Headers();
  headers.set('accept', 'text/html');
  headers.set('origin', base);
  headers.set('referer', `${base}/`);
  const cookie = cookieHeader(jar);
  if (cookie.length > 0) {
    headers.set('cookie', cookie);
  }
  const response = await fetch(url, { headers, redirect: 'manual' });
  storeCookies(jar, response);
  return response;
}

async function followUntil(
  base: string,
  jar: Map<string, string>,
  start: URL,
  done: (url: URL) => boolean,
): Promise<URL> {
  let current = start;
  for (let hop = 0; hop < 8; hop += 1) {
    if (done(current)) {
      return current;
    }
    const response = await request(base, jar, current);
    const location = response.headers.get('location');
    if (location) {
      current = new URL(location, current);
      continue;
    }
    const body: unknown = await response.json().catch(() => null);
    if (isRedirectBody(body)) {
      current = new URL(body.url, current);
      continue;
    }
    throw new Error(
      `missing redirect from ${current.href} (${response.status}) ${JSON.stringify(body)}`,
    );
  }
  throw new Error(`too many redirects from ${start.href}`);
}

function isRedirectBody(value: unknown): value is { url: string } {
  return (
    typeof value === 'object' && value !== null && 'url' in value && typeof value.url === 'string'
  );
}

function isChangeBody(value: unknown): value is { mustChangePassword: true; changeTicket: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'changeTicket' in value &&
    typeof value.changeTicket === 'string'
  );
}

function isErrorBody(value: unknown): value is { error: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error === 'string'
  );
}

function sessionUser(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('user' in value)) {
    return null;
  }
  return value.user ?? null;
}

async function openIamDatabase(): Promise<{ url: string; stop: () => Promise<void> }> {
  const adminUrl = externalAdminUrl(process.env);
  if (adminUrl) {
    const url = await ensureDatabase(adminUrl, testDatabaseName(process.env));
    console.info('iam integration database: postgres service (database iam)');
    return { url, stop: async () => undefined };
  }
  console.info('iam integration database: testcontainers postgres:18');
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase(testDatabaseName(process.env))
    .withUsername('iam')
    .withPassword('iam')
    .start();
  return {
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}

type Called = {
  status: number;
  body: unknown;
  setCookie: string[];
  location: string | null;
  cacheControl: string | null;
};

/**
 * A browser navigation to `url`. Node fetch sends `sec-fetch-mode: cors`, and
 * the provider then answers JSON with no Location header.
 */
function navigationLocation(url: URL): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: Number(url.port),
        method: 'GET',
        path: `${url.pathname}${url.search}`,
        headers: { host: url.host, accept: 'text/html' },
      },
      (res) => {
        res.resume();
        resolve(headerText(res.headers.location));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function headerText(header: string | string[] | undefined): string {
  if (typeof header === 'string') {
    return header;
  }
  if (header === undefined) {
    return '';
  }
  return header[0] ?? '';
}

/**
 * Calls the server at `connectBase` with a chosen Host header, so one listener can
 * stand for several customers' host names.
 */
function rawCall(
  connectBase: string,
  host: string,
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
  origin?: string,
): Promise<Called> {
  const target = new URL(connectBase);
  const payload = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: Number(target.port),
        method,
        path,
        headers: {
          host,
          accept: 'application/json',
          ...(payload
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(payload),
                origin: origin ?? `http://${host}`,
              }
            : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: unknown = text;
          try {
            parsed = JSON.parse(text);
          } catch {
            // The sign-in page is HTML.
          }
          const cookies = res.headers['set-cookie'];
          resolve({
            status: res.statusCode ?? 0,
            body: parsed,
            setCookie: cookies ?? [],
            location: res.headers.location ?? null,
            cacheControl: res.headers['cache-control'] ?? null,
          });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

function signIn(connectBase: string, employeeCode: string, password: string): Promise<Called> {
  return rawCall(
    connectBase,
    new URL(connectBase).host,
    'POST',
    '/api/auth/sign-in/employee-code',
    {
      employeeCode,
      password,
    },
  );
}

function changePassword(
  connectBase: string,
  changeTicket: string,
  newPassword: string,
): Promise<Called> {
  return rawCall(
    connectBase,
    new URL(connectBase).host,
    'POST',
    '/api/auth/sign-in/change-password',
    {
      changeTicket,
      newPassword,
    },
  );
}

async function completeChange(
  connectBase: string,
  employeeCode: string,
  temporaryPassword: string,
  newPassword: string,
): Promise<Called> {
  const forced = await signIn(connectBase, employeeCode, temporaryPassword);
  if (!isChangeBody(forced.body)) {
    throw new Error(`no change step: ${forced.status} ${JSON.stringify(forced.body)}`);
  }
  return changePassword(connectBase, forced.body.changeTicket, newPassword);
}

function hasSession(called: Called): boolean {
  return called.setCookie.some((cookie) => cookie.includes('session_token'));
}
