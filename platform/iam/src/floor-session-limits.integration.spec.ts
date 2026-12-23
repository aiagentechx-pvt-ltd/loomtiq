import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice } from './floor-device.js';
import { ACCESS_TOKEN_LIFETIME_SECONDS } from './floor-session-limits.js';
import { addOrganizationHost } from './host.js';
import { openIntegrationDatabase } from './integration-database.js';
import { provisionLogin } from './login.js';
import { issuePin } from './pin.js';
import { savePolicyLevel } from './policy.js';
import { oauthRefreshToken, organization, pinCredential, session } from './schema.js';

const issuerOrigin = 'http://127.0.0.1:4104';
const apiAudience = 'http://localhost:3000';
const password = 'the-password-1';
const fieldClient = { id: 'loomtiq-field', redirect: 'com.loomtiq.field:/oauth/callback' };
const webClient = { id: 'loomtiq-web', redirect: `${issuerOrigin}/oidc-callback` };
type Client = typeof fieldClient;

const IDLE_MINUTES = 5;
const ABSOLUTE_HOURS = 2;
const MINUTE_SECONDS = 60;
const HOUR_SECONDS = 60 * MINUTE_SECONDS;
/** The oldest a last refresh may be. */
const IDLE_LIMIT_SECONDS = ACCESS_TOKEN_LIFETIME_SECONDS + IDLE_MINUTES * MINUTE_SECONDS;

const env = loadEnv({
  NODE_ENV: 'test',
  IAM_API_AUDIENCE: apiAudience,
  IAM_BASE_URL: issuerOrigin,
  IAM_TRUSTED_ORIGINS: issuerOrigin,
  IAM_WEB_CLIENT_ID: webClient.id,
  IAM_WEB_REDIRECT_URIS: webClient.redirect,
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${issuerOrigin}/signed-out`,
  IAM_NATIVE_CLIENT_ID: fieldClient.id,
  IAM_NATIVE_REDIRECT_URIS: fieldClient.redirect,
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
  BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
  IAM_TRUSTED_PROXY_HOPS: '0',
});

const redirectAnswer = z.object({ url: z.string() });
const tokenAnswer = z.object({ refresh_token: z.string() });

describe('the limits of a floor session (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;
  let host: string;
  let userId: string;
  let employeeCode: string;

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    auth = createAuth(db, env);
    await ensureWebClient(auth, env);
    await ensureNativeClient(auth, env);
  });

  afterAll(() => close());

  beforeEach(async () => {
    organizationId = randomUUID();
    host = `${organizationId}.example.test`;
    employeeCode = `FL-${organizationId.slice(0, 8)}`;
    await db.insert(organization).values({
      id: organizationId,
      name: `Floor limits ${organizationId}`,
      slug: `floor-limits-${organizationId}`,
      createdAt: new Date(),
    });
    await addOrganizationHost(db, organizationId, host);
    await savePolicyLevel(db, {
      organizationId,
      application: null,
      patch: { idleMinutes: IDLE_MINUTES, absoluteHours: ABSOLUTE_HOURS },
      expectedVersion: 0,
      updatedBy: 'admin-1',
    });
    ({ userId } = await provisionLogin(
      { auth, db },
      { organizationId, loginId: employeeCode, name: 'Asha' },
      { password, mustChange: false, temporaryExpiresAt: null },
    ));
  });

  afterEach(async () => {
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  const post = (path: string, body: Record<string, unknown>, cookie = '') =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          origin: issuerOrigin,
          host,
          cookie,
          [PEER_HEADER]: '10.9.8.7',
        },
        body: JSON.stringify(body),
      }),
    );

  /** Asks for a code, with the cookie of a session when one is given. */
  async function authorise(client: Client, given: { prompt?: string; cookie?: string }) {
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
      state: randomUUID(),
      client_id: client.id,
      redirect_uri: client.redirect,
      response_type: 'code',
      scope: 'openid offline_access',
      resource: apiAudience,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      ...(given.prompt ? { prompt: given.prompt } : {}),
    });
    const answer = await auth.handler(
      new Request(`${issuerOrigin}/api/auth/oauth2/authorize?${query.toString()}`, {
        headers: { cookie: given.cookie ?? '' },
      }),
    );
    const location =
      answer.headers.get('location') ?? redirectAnswer.parse(await answer.json()).url;
    return { redirect: new URL(location, issuerOrigin), verifier };
  }

  const requestTokens = (form: Record<string, string>) =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ resource: apiAudience, ...form }).toString(),
      }),
    );

  /** Starts an authorisation request, finishes it with `signIn`, and exchanges its code. */
  async function tokensAfter(
    client: Client,
    signIn: (oauthQuery: string) => Promise<Response>,
  ): Promise<{ refreshToken: string; cookie: string }> {
    const started = await authorise(client, { prompt: 'login' });
    const answer = await signIn(started.redirect.search.slice(1));
    expect(answer.status).toBe(200);
    const cookie = answer.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');
    const finished = new URL(redirectAnswer.parse(await answer.json()).url);
    const exchanged = await requestTokens({
      grant_type: 'authorization_code',
      client_id: client.id,
      redirect_uri: client.redirect,
      code: finished.searchParams.get('code') ?? '',
      code_verifier: started.verifier,
    });
    expect(exchanged.status).toBe(200);
    return { refreshToken: tokenAnswer.parse(await exchanged.json()).refresh_token, cookie };
  }

  async function signInAtFloor() {
    const device = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: 'Gate 2',
      enrolledBy: 'admin-1',
    });
    const { temporaryPin } = await issuePin(db, { organizationId, userId, issuedBy: 'admin-1' });
    await db
      .update(pinCredential)
      .set({ mustChange: false, expiresAt: null })
      .where(eq(pinCredential.userId, userId));
    return tokensAfter(fieldClient, (oauthQuery) =>
      post('/sign-in/floor', {
        deviceCredential: device.credential,
        employeeCode,
        pin: temporaryPin,
        oauth_query: oauthQuery,
      }),
    );
  }

  const signInWithPassword = (client: Client) =>
    tokensAfter(client, (oauthQuery) =>
      post('/sign-in/employee-code', { employeeCode, password, oauth_query: oauthQuery }),
    );

  const refresh = (client: Client, refreshToken: string) =>
    requestTokens({
      grant_type: 'refresh_token',
      client_id: client.id,
      refresh_token: refreshToken,
    });

  async function refreshSuccessfully(client: Client, refreshToken: string): Promise<string> {
    const answer = await refresh(client, refreshToken);
    expect(answer.status).toBe(200);
    return tokenAnswer.parse(await answer.json()).refresh_token;
  }

  async function sessionOfPerson() {
    const [found] = await db.select().from(session).where(eq(session.userId, userId));
    if (!found) {
      throw new Error('The person has no session.');
    }
    return found;
  }

  /** Lets time pass for the person's session and tokens, by moving their instants back. */
  async function letPass(seconds: number): Promise<void> {
    const ago = sql`make_interval(secs => ${seconds})`;
    await db
      .update(session)
      .set({
        createdAt: sql`${session.createdAt} - ${ago}`,
        expiresAt: sql`${session.expiresAt} - ${ago}`,
      })
      .where(eq(session.userId, userId));
    await db
      .update(oauthRefreshToken)
      .set({
        createdAt: sql`${oauthRefreshToken.createdAt} - ${ago}`,
        rotatedAt: sql`${oauthRefreshToken.rotatedAt} - ${ago}`,
        rotationReplayExpiresAt: sql`${oauthRefreshToken.rotationReplayExpiresAt} - ${ago}`,
      })
      .where(eq(oauthRefreshToken.userId, userId));
  }

  async function expectSignedOut(answer: Response): Promise<void> {
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: 'invalid_grant' });
    expect(await db.select().from(session).where(eq(session.userId, userId))).toEqual([]);
    expect(
      await db.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId)),
    ).toEqual([]);
  }

  it('#641 TC1 a floor session past absoluteHours is signed out at the next refresh, however active it was', async () => {
    let { refreshToken } = await signInAtFloor();
    const made = await sessionOfPerson();
    expect(made.expiresAt.getTime() - made.createdAt.getTime()).toBe(
      ABSOLUTE_HOURS * HOUR_SECONDS * 1000,
    );
    const step = ACCESS_TOKEN_LIFETIME_SECONDS;
    for (let passed = step; passed < ABSOLUTE_HOURS * HOUR_SECONDS; passed += step) {
      await letPass(step);
      refreshToken = await refreshSuccessfully(fieldClient, refreshToken);
    }

    await letPass(step);

    await expectSignedOut(await refresh(fieldClient, refreshToken));
  });

  it('#641 TC2 a floor session with no refresh for the access token lifetime plus idleMinutes is signed out', async () => {
    const { refreshToken } = await signInAtFloor();

    await letPass(IDLE_LIMIT_SECONDS + 1);

    await expectSignedOut(await refresh(fieldClient, refreshToken));
  });

  it('#641 TC3 a refresh inside the limits works and the idle time starts again', async () => {
    const { refreshToken } = await signInAtFloor();
    // Later than idleMinutes: a working person's app does not refresh before its access token runs out.
    await letPass(IDLE_LIMIT_SECONDS - MINUTE_SECONDS);
    const second = await refreshSuccessfully(fieldClient, refreshToken);

    await letPass(IDLE_LIMIT_SECONDS - MINUTE_SECONDS);

    await refreshSuccessfully(fieldClient, second);
  });

  it('#641 TC3 a refresh sent again after a lost answer counts from the refresh, not from the old token', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(IDLE_LIMIT_SECONDS - 10);
    const second = await refreshSuccessfully(fieldClient, refreshToken);

    await letPass(30);

    expect(await refreshSuccessfully(fieldClient, refreshToken)).toBe(second);
  });

  it.each([
    ['the absolute limit', ABSOLUTE_HOURS * HOUR_SECONDS],
    ['the idle limit', IDLE_LIMIT_SECONDS],
  ])(
    '#641 TC7 a grant type written with a space does not get a refresh past %s',
    async (_name, limitSeconds) => {
      const { refreshToken } = await signInAtFloor();

      await letPass(limitSeconds + 1);

      await expectSignedOut(
        await requestTokens({
          // The provider trims the grant type, so it takes this as a refresh.
          grant_type: 'refresh_token ',
          client_id: fieldClient.id,
          refresh_token: refreshToken,
        }),
      );
    },
  );

  it('#641 TC7 a lost answer is not repeated once the absolute limit has passed', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(IDLE_LIMIT_SECONDS - MINUTE_SECONDS);
    await refreshSuccessfully(fieldClient, refreshToken);
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1) })
      .where(eq(session.userId, userId));

    await expectSignedOut(await refresh(fieldClient, refreshToken));
  });

  it.each([
    ['no prompt', {}],
    ['prompt=none', { prompt: 'none' }],
  ])('#641 TC4 a floor session cookie gets no new code (%s)', async (_name, asked) => {
    const { cookie } = await signInAtFloor();

    const { redirect } = await authorise(fieldClient, { ...asked, cookie });

    expect(redirect.searchParams.get('code')).toBeNull();
  });

  it('#641 TC4 a floor session cookie gets no code from another route that carries a signed request', async () => {
    const { cookie } = await signInAtFloor();
    const started = await authorise(fieldClient, { prompt: 'login' });

    const answer = await post(
      '/update-user',
      { name: 'Asha', oauth_query: started.redirect.search.slice(1) },
      cookie,
    );

    expect(await answer.text()).not.toContain('code=');
  });

  it('#641 TC5 reading the session with its cookie does not extend a floor session', async () => {
    const { cookie } = await signInAtFloor();
    const before = await sessionOfPerson();

    const answer = await auth.handler(
      new Request(`${issuerOrigin}/api/auth/get-session`, { headers: { cookie } }),
    );

    expect(await answer.json()).toBeNull();
    expect((await sessionOfPerson()).expiresAt).toEqual(before.expiresAt);
  });

  it('#641 TC5 signing out with the cookie still ends the floor session and its tokens', async () => {
    const { cookie, refreshToken } = await signInAtFloor();

    expect((await post('/sign-out', {}, cookie)).status).toBe(200);

    await expectSignedOut(await refresh(fieldClient, refreshToken));
  });

  it.each([
    ['web', webClient],
    ['field app browser', fieldClient],
  ])(
    '#641 TC6 a password session without a device has none of these limits (%s)',
    async (_name, client) => {
      const { cookie, refreshToken } = await signInWithPassword(client);
      expect((await sessionOfPerson()).deviceId).toBeNull();
      const again = await authorise(client, { prompt: 'none', cookie });
      expect(again.redirect.searchParams.get('code')).toBeTruthy();

      // Past the idle and absolute limits, and past the session's own seven days.
      await letPass(8 * 24 * HOUR_SECONDS);

      await refreshSuccessfully(client, refreshToken);
    },
  );
});
