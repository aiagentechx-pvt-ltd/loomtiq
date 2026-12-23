import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice } from './floor-device.js';
import { IDLE_GRACE_SECONDS } from './floor-session-limits.js';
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
/** The most activity reports one address may send in a minute. */
const REPORTS_PER_MINUTE = 1000;
/** How long ago the last activity may be. */
const IDLE_LIMIT_SECONDS = IDLE_MINUTES * MINUTE_SECONDS + IDLE_GRACE_SECONDS;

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

  const post = (
    path: string,
    body: Record<string, unknown>,
    { cookie = '', peer = '10.9.8.7' }: { cookie?: string; peer?: string } = {},
  ) =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          origin: issuerOrigin,
          host,
          cookie,
          [PEER_HEADER]: peer,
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

  const reportActivity = (refreshToken: string, idleSeconds = 0) =>
    post('/floor/activity', { refreshToken, idleSeconds });

  async function reportSuccessfully(refreshToken: string, idleSeconds = 0): Promise<void> {
    const answer = await reportActivity(refreshToken, idleSeconds);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('cache-control')).toBe('no-store');
  }

  async function expectReportRefused(answer: Response): Promise<void> {
    expect(answer.status).toBe(401);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(await answer.json()).toMatchObject({ code: 'NO_FLOOR_SESSION' });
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
        lastActiveAt: sql`${session.lastActiveAt} - ${ago}`,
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
    const { refreshToken } = await signInAtFloor();
    const made = await sessionOfPerson();
    expect(made.expiresAt.getTime() - made.createdAt.getTime()).toBe(
      ABSOLUTE_HOURS * HOUR_SECONDS * 1000,
    );
    const step = IDLE_MINUTES * MINUTE_SECONDS;
    for (let passed = step; passed < ABSOLUTE_HOURS * HOUR_SECONDS; passed += step) {
      await letPass(step);
      await reportSuccessfully(refreshToken);
    }

    await letPass(step);

    await expectSignedOut(await refresh(fieldClient, refreshToken));
  });

  it('#641 TC2 a floor session is signed out idleMinutes and the grace after the last activity', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(IDLE_MINUTES * MINUTE_SECONDS);
    await reportSuccessfully(refreshToken);

    await letPass(IDLE_LIMIT_SECONDS + 1);

    await expectSignedOut(await refresh(fieldClient, refreshToken));
  });

  it('#641 TC3 activity starts the idle time again', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(IDLE_LIMIT_SECONDS - 10);
    await reportSuccessfully(refreshToken);

    await letPass(IDLE_LIMIT_SECONDS - 10);

    await refreshSuccessfully(fieldClient, refreshToken);
  });

  it('#641 TC3 a refresh with no activity does not start the idle time again', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(IDLE_LIMIT_SECONDS - 10);
    const second = await refreshSuccessfully(fieldClient, refreshToken);

    await letPass(20);

    await expectSignedOut(await refresh(fieldClient, second));
  });

  it('#641 TC3 a refresh sent again after a lost answer gets the same answer', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(IDLE_LIMIT_SECONDS - MINUTE_SECONDS);
    const second = await refreshSuccessfully(fieldClient, refreshToken);

    await letPass(30);

    expect(await refreshSuccessfully(fieldClient, refreshToken)).toBe(second);
  });

  it('#641 TC8 a late report counts from the activity, not from when it arrives', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(2 * MINUTE_SECONDS);

    await reportSuccessfully(refreshToken, MINUTE_SECONDS);

    await letPass(IDLE_LIMIT_SECONDS - MINUTE_SECONDS + 1);
    await expectSignedOut(await refresh(fieldClient, refreshToken));
  });

  it('#641 TC8 a report of older activity does not shorten the idle time', async () => {
    const { refreshToken } = await signInAtFloor();
    await letPass(2 * MINUTE_SECONDS);
    await reportSuccessfully(refreshToken);
    const { lastActiveAt } = await sessionOfPerson();

    await reportSuccessfully(refreshToken, MINUTE_SECONDS);

    expect((await sessionOfPerson()).lastActiveAt).toEqual(lastActiveAt);
  });

  it('#641 TC8 a report does not move the absolute limit', async () => {
    const { refreshToken } = await signInAtFloor();
    const { expiresAt } = await sessionOfPerson();

    await reportSuccessfully(refreshToken);

    expect((await sessionOfPerson()).expiresAt).toEqual(expiresAt);
  });

  it.each([
    ['idle', IDLE_LIMIT_SECONDS],
    ['absolute', ABSOLUTE_HOURS * HOUR_SECONDS],
  ])(
    '#641 TC9 a report does not bring back a session past its %s limit',
    async (_name, limitSeconds) => {
      const { refreshToken } = await signInAtFloor();
      await letPass(limitSeconds + 1);

      await expectReportRefused(await reportActivity(refreshToken));

      await expectSignedOut(await refresh(fieldClient, refreshToken));
    },
  );

  it('#641 TC9 a report after the sign-out is refused and makes no session', async () => {
    const { cookie, refreshToken } = await signInAtFloor();
    await post('/sign-out', {}, { cookie });

    await expectReportRefused(await reportActivity(refreshToken));

    expect(await db.select().from(session).where(eq(session.userId, userId))).toEqual([]);
  });

  it('#641 TC9 a report with a refresh token that was used is refused', async () => {
    const { refreshToken } = await signInAtFloor();
    const second = await refreshSuccessfully(fieldClient, refreshToken);

    await expectReportRefused(await reportActivity(refreshToken));

    await reportSuccessfully(second);
  });

  it.each([
    ['web', webClient],
    ['field app browser', fieldClient],
  ])('#641 TC9 a password session cannot report activity (%s)', async (_name, client) => {
    const { refreshToken } = await signInWithPassword(client);
    const { lastActiveAt } = await sessionOfPerson();

    await expectReportRefused(await reportActivity(refreshToken));

    expect((await sessionOfPerson()).lastActiveAt).toEqual(lastActiveAt);
  });

  it.each([
    ['no token', { idleSeconds: 0 }],
    ['an unknown token', { refreshToken: 'unknown', idleSeconds: 0 }],
  ])('#641 TC9 a report with %s is refused', async (_name, body) => {
    await expectReportRefused(await post('/floor/activity', body));
  });

  it.each([
    ['in the future', -1],
    ['that is not a whole number', 0.5],
  ])('#641 TC9 activity %s is refused', async (_name, idleSeconds) => {
    const { refreshToken } = await signInAtFloor();

    await expectReportRefused(await reportActivity(refreshToken, idleSeconds));
  });

  it('#641 TC10 a session made without a time of activity starts with a full idle time', async () => {
    const before = Date.now();
    await signInWithPassword(fieldClient);

    const { lastActiveAt } = await sessionOfPerson();

    // The database's clock can be a little off this one's.
    expect(Math.abs(lastActiveAt.getTime() - before)).toBeLessThan(MINUTE_SECONDS * 1000);
  });

  it('#641 TC9 reports past the limit of one address are refused, and another address is not slowed', async () => {
    const { refreshToken } = await signInAtFloor();
    const busyAddress = '10.9.8.8';
    for (let sent = 0; sent < REPORTS_PER_MINUTE; sent += 1) {
      await post('/floor/activity', {}, { peer: busyAddress });
    }

    const limited = await post(
      '/floor/activity',
      { refreshToken, idleSeconds: 0 },
      { peer: busyAddress },
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get('cache-control')).toBe('no-store');
    await reportSuccessfully(refreshToken);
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
      { cookie },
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

    expect((await post('/sign-out', {}, { cookie })).status).toBe(200);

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
