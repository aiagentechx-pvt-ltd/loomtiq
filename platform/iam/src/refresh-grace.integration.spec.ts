import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv, type IamEnv } from './env.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { openIntegrationDatabase } from './integration-database.js';
import { provisionLogin } from './login.js';
import { getsReuseWindow, NATIVE_REFRESH_REUSE_SECONDS } from './refresh-grace.js';
import { revokeUser, storedRefreshToken } from './revoke-user.js';
import { oauthRefreshToken, organization, session } from './schema.js';

// The library switches its rate limiter on only in production, and decides when it is imported.
vi.hoisted(() => {
  process.env.NODE_ENV = 'production';
});

const origin = 'http://127.0.0.1:4101';
const audience = 'http://localhost:3000';
const webClientId = 'loomtiq-web';
const nativeClientId = 'loomtiq-field';

/** The limit for the token endpoint (#1220), per client address and minute. */
const TOKEN_REQUESTS_PER_MINUTE = 200;
const formType = 'application/x-www-form-urlencoded';

const tokensSchema = z.object({ access_token: z.string(), refresh_token: z.string() });

describe('a refresh token sent again after a lost answer (integration)', () => {
  let db: IamDatabase;
  let env: IamEnv;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;
  let userId: string;

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    env = loadEnv({
      NODE_ENV: 'development',
      IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      IAM_BASE_URL: origin,
      IAM_WEB_CLIENT_ID: webClientId,
      IAM_NATIVE_CLIENT_ID: nativeClientId,
      IAM_NATIVE_REDIRECT_URIS: 'com.loomtiq.field:/oauth/callback',
      IAM_DISPLAY_NAME: 'loomtiq',
      IAM_WEB_REDIRECT_URIS: `${origin}/oidc-callback`,
      IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${origin}/signed-out`,
      IAM_API_AUDIENCE: audience,
      IAM_TRUSTED_ORIGINS: origin,
      IAM_TRUSTED_PROXY_HOPS: '0',
      IAM_SEED_LOGIN_ID: 'EMP-0001',
      IAM_SEED_PASSWORD: 'local-dev-password',
      IAM_SEED_ORG_SLUG: 'dev',
    });
    auth = createAuth(db, env);
    await ensureWebClient(auth, env);
    await ensureNativeClient(auth, env);
  });

  afterAll(() => close());

  beforeEach(async () => {
    organizationId = randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: `Refresh grace ${organizationId}`,
      slug: `refresh-grace-${organizationId}`,
      createdAt: new Date(),
    });
    ({ userId } = await provisionLogin(
      { auth, db },
      { organizationId, loginId: `RG-${randomUUID()}`, name: 'Asha' },
      { password: 'the-password-1', mustChange: false, temporaryExpiresAt: null },
    ));
  });

  afterEach(async () => {
    await revokeUser({ db }, userId);
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  /** One sign-in as the code exchange leaves it: a session and its first refresh token. */
  async function signIn(
    clientId: string,
    given: { deviceId?: string; authorizationCodeId?: null } = {},
  ): Promise<string> {
    const { deviceId, authorizationCodeId = randomUUID() } = given;
    const ctx = await auth.$context;
    const created = await ctx.internalAdapter.createSession(
      userId,
      false,
      deviceId ? { deviceId } : {},
      true,
    );
    const refreshToken = randomUUID();
    await db.insert(oauthRefreshToken).values({
      token: storedRefreshToken(refreshToken),
      clientId,
      sessionId: created.id,
      userId,
      authorizationCodeId,
      resources: [audience],
      scopes: ['openid', 'offline_access'],
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    return refreshToken;
  }

  let requestsSent = 0;
  /** Its own client address for each request, unless a test counts requests from one. */
  const newAddress = (): string => {
    requestsSent += 1;
    return `198.51.100.${requestsSent}`;
  };

  const send = (
    iam: IamAuth,
    path: string,
    content: { type: string; body: string; address?: string },
  ): Promise<Response> =>
    iam.handler(
      new Request(`${origin}/api/auth/oauth2/${path}`, {
        method: 'POST',
        headers: {
          'content-type': content.type,
          [PEER_HEADER]: content.address ?? newAddress(),
          origin,
        },
        body: content.body,
      }),
    );

  const post = (iam: IamAuth, path: string, form: Record<string, string>): Promise<Response> =>
    send(iam, path, { type: formType, body: new URLSearchParams(form).toString() });

  const refresh = (clientId: string, refreshToken: string, iam = auth): Promise<Response> =>
    post(iam, 'token', {
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: refreshToken,
      resource: audience,
    });

  /** The field app's sign-out. */
  const signOut = (refreshToken: string, iam = auth): Promise<Response> =>
    post(iam, 'revoke', {
      token: refreshToken,
      token_type_hint: 'refresh_token',
      client_id: nativeClientId,
    });

  async function refreshed(clientId: string, refreshToken: string, iam = auth) {
    const response = await refresh(clientId, refreshToken, iam);
    expect(response.status).toBe(200);
    return tokensSchema.parse(await response.json());
  }

  async function expectRefused(response: Response): Promise<void> {
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' });
  }

  const familyOf = (clientId: string) =>
    db
      .select()
      .from(oauthRefreshToken)
      .where(eq(oauthRefreshToken.userId, userId))
      .then((rows) => rows.filter((row) => row.clientId === clientId));

  async function rowOf(refreshToken: string) {
    const [row] = await db
      .select()
      .from(oauthRefreshToken)
      .where(eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)));
    if (!row) {
      throw new Error('The refresh token has no row.');
    }
    return row;
  }

  it('#901 TC1 the field app sends the old token again inside the window, gets the same tokens, and goes on', async () => {
    const old = await signIn(nativeClientId);
    const first = await refreshed(nativeClientId, old);

    const again = await refreshed(nativeClientId, old);

    expect(again.refresh_token).toBe(first.refresh_token);
    expect(again.access_token).toBe(first.access_token);
    const row = await rowOf(old);
    const openFor = Number(row.rotationReplayExpiresAt) - Number(row.rotatedAt);
    expect(openFor).toBe(NATIVE_REFRESH_REUSE_SECONDS * 1000);
    // The provider keeps the answer encrypted.
    expect(row.rotationReplayResponse).toBeTruthy();
    expect(row.rotationReplayResponse).not.toContain(first.refresh_token);
    await refreshed(nativeClientId, again.refresh_token);
  });

  it('#901 TC1 a field app refresh is counted once by the rate limiter, so the whole limit is usable', async () => {
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: nativeClientId,
      refresh_token: await signIn(nativeClientId),
      resource: audience,
    });
    const statuses: number[] = [];
    for (let sent = 0; sent <= TOKEN_REQUESTS_PER_MINUTE; sent += 1) {
      const answer = await send(auth, 'token', {
        type: formType,
        body: form.toString(),
        address: '203.0.113.7',
      });
      statuses.push(answer.status);
    }

    const allowed = Array.from({ length: TOKEN_REQUESTS_PER_MINUTE }, () => 200);
    expect(statuses).toEqual([...allowed, 429]);
  });

  it('#901 TC1 a field app refresh is counted once also when the minute began with a web request', async () => {
    const address = '203.0.113.8';
    const requestStatus = async (form: Record<string, string>): Promise<number> => {
      const body = new URLSearchParams(form).toString();
      return (await send(auth, 'token', { type: formType, body, address })).status;
    };
    const refreshStatus = (refreshToken: string) =>
      requestStatus({
        grant_type: 'refresh_token',
        client_id: nativeClientId,
        refresh_token: refreshToken,
        resource: audience,
      });
    const minuteStart = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(minuteStart);
    try {
      expect(await requestStatus({ client_id: webClientId })).toBe(400);
      clock.mockReturnValue(minuteStart + 50_000);
      const refreshToken = await signIn(nativeClientId);
      for (let sent = 1; sent < TOKEN_REQUESTS_PER_MINUTE; sent += 1) {
        expect(await refreshStatus(refreshToken)).toBe(200);
      }

      // A new minute for the one count; a second count would have begun with the first refresh, with room for one more.
      clock.mockReturnValue(minuteStart + 61_000);
      const nextToken = await signIn(nativeClientId);
      expect(await refreshStatus(nextToken)).toBe(200);
      expect(await refreshStatus(nextToken)).toBe(200);
    } finally {
      clock.mockRestore();
    }
  });

  it('#901 TC2 after the window the old token is refused and the family is gone', async () => {
    const old = await signIn(nativeClientId);
    const first = await refreshed(nativeClientId, old);
    await db
      .update(oauthRefreshToken)
      .set({ rotationReplayExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(oauthRefreshToken.token, storedRefreshToken(old)));

    await expectRefused(await refresh(nativeClientId, old));

    expect(await familyOf(nativeClientId)).toEqual([]);
    await expectRefused(await refresh(nativeClientId, first.refresh_token));
  });

  it('#901 TC3 the web client never gets a window: the old token is refused at once and the family is gone', async () => {
    const old = await signIn(webClientId);
    await refreshed(webClientId, old);
    expect(await rowOf(old)).toMatchObject({
      rotationReplayExpiresAt: null,
      rotationReplayResponse: null,
    });

    await expectRefused(await refresh(webClientId, old));

    expect(await familyOf(webClientId)).toEqual([]);
  });

  async function expectNoWindow(clientId: string): Promise<void> {
    const family = await familyOf(clientId);
    expect(family.length).toBeGreaterThan(0);
    for (const row of family) {
      expect(row).toMatchObject({ rotationReplayExpiresAt: null, rotationReplayResponse: null });
    }
  }

  it('#901 TC3 a body read as JSON by one side and as a form by the other opens no window for a web token', async () => {
    const webToken = await signIn(webClientId);

    // The hook reads the JSON members; the provider takes the client from the text between the "&".
    await send(auth, 'token', {
      type: `application/json, ${formType}`,
      body: JSON.stringify({
        grant_type: 'refresh_token',
        client_id: nativeClientId,
        refresh_token: webToken,
        resource: audience,
        x: `&client_id=${webClientId}&`,
      }),
    });

    await expectNoWindow(webClientId);
  });

  it.each([
    ['web first', [webClientId, nativeClientId]],
    ['native first', [nativeClientId, webClientId]],
  ])('#901 TC3 a repeated client_id is refused and opens no window (%s)', async (_name, ids) => {
    const webToken = await signIn(webClientId);
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: webToken,
      resource: audience,
    });
    for (const id of ids) {
      form.append('client_id', id);
    }

    const answer = await send(auth, 'token', { type: formType, body: form.toString() });

    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: 'invalid_request' });
    await expectNoWindow(webClientId);
  });

  it('#901 TC3 a web token sent under the native client is refused and opens no window', async () => {
    const webToken = await signIn(webClientId);

    await expectRefused(await refresh(nativeClientId, webToken));

    await expectNoWindow(webClientId);
    expect((await rowOf(webToken)).revoked).toBeNull();
  });

  it('#901 TC3 only a token issued to the native client gets the window, whatever the request says', async () => {
    const asked = (refreshToken: string) =>
      getsReuseWindow(
        db,
        {
          path: '/oauth2/token',
          body: {
            grant_type: 'refresh_token',
            client_id: nativeClientId,
            refresh_token: refreshToken,
          },
          contentType: formType,
          authorization: null,
        },
        nativeClientId,
      );

    expect(await asked(await signIn(webClientId))).toBe(false);
    expect(await asked('a-token-nobody-has')).toBe(false);
    expect(await asked(await signIn(nativeClientId))).toBe(true);
  });

  it('#901 TC4 without a native client configured, no client gets a window', async () => {
    const strict = createAuth(db, { ...env, nativeClient: null });
    for (const clientId of [webClientId, nativeClientId]) {
      const old = await signIn(clientId);
      await refreshed(clientId, old, strict);

      await expectRefused(await refresh(clientId, old, strict));

      expect(await familyOf(clientId)).toEqual([]);
    }
  });

  it('#901 TC5 a revoked user gets nothing for the old token inside the window', async () => {
    const old = await signIn(nativeClientId);
    await refreshed(nativeClientId, old);

    await revokeUser({ db }, userId);

    await expectRefused(await refresh(nativeClientId, old));
  });

  it('#901 TC5 a revoked device gets nothing for the old token inside the window', async () => {
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    const old = await signIn(nativeClientId, { deviceId: device.id });
    await refreshed(nativeClientId, old);

    await revokeDevice(db, {
      organizationId,
      id: device.id,
      expectedVersion: device.version,
      revokedBy: 'admin-1',
    });

    await expectRefused(await refresh(nativeClientId, old));
  });

  it('#901 TC5 ending the session of a floor device removes its open window', async () => {
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    const old = await signIn(nativeClientId, { deviceId: device.id });
    await refreshed(nativeClientId, old);
    expect((await rowOf(old)).rotationReplayExpiresAt).not.toBeNull();
    const [onDevice] = await db.select().from(session).where(eq(session.deviceId, device.id));
    if (!onDevice) {
      throw new Error('The device has no session.');
    }

    // As Better Auth ends one on sign-out, end-session and expiry.
    const ctx = await auth.$context;
    await ctx.internalAdapter.deleteSession(onDevice.token);

    expect(await familyOf(nativeClientId)).toEqual([]);
    await expectRefused(await refresh(nativeClientId, old));
  });

  it('#901 TC5 a signed-out app gets nothing for any older token inside the window', async () => {
    const oldest = await signIn(nativeClientId);
    const older = await refreshed(nativeClientId, oldest);
    const current = await refreshed(nativeClientId, older.refresh_token);

    expect((await signOut(current.refresh_token)).status).toBe(200);

    for (const token of [oldest, older.refresh_token]) {
      expect(await rowOf(token)).toMatchObject({
        rotationReplayExpiresAt: null,
        rotationReplayResponse: null,
      });
    }
    await expectRefused(await refresh(nativeClientId, older.refresh_token));
    await expectRefused(await refresh(nativeClientId, oldest));
  });

  it('#901 TC5 a sign-in without an authorization code id is found by its session', async () => {
    const old = await signIn(nativeClientId, { authorizationCodeId: null });
    const current = await refreshed(nativeClientId, old);

    expect((await signOut(current.refresh_token)).status).toBe(200);

    expect((await rowOf(old)).rotationReplayExpiresAt).toBeNull();
    await expectRefused(await refresh(nativeClientId, old));
  });

  it('#901 TC5 a sign-out with the rotated token itself leaves nothing to repeat', async () => {
    const old = await signIn(nativeClientId);
    await refreshed(nativeClientId, old);

    await signOut(old);

    // The provider takes a revoked token at sign-out as theft and deletes the whole family.
    expect(await familyOf(nativeClientId)).toEqual([]);
    await expectRefused(await refresh(nativeClientId, old));
  });

  it('#901 TC5 when the window cannot be closed, the sign-out fails and the token is not revoked', async () => {
    let refusedUpdates = 0;
    // Refuses only the update that closes a window; every other write goes through.
    const failingDb = new Proxy(db, {
      get(target, property) {
        if (property !== 'update') {
          return Reflect.get(target, property);
        }
        return (table: typeof oauthRefreshToken) => {
          const update = target.update(table);
          return {
            set(values: Partial<typeof oauthRefreshToken.$inferInsert>) {
              if (values.rotationReplayExpiresAt === null) {
                refusedUpdates += 1;
                throw new Error('The window could not be closed.');
              }
              return update.set(values);
            },
          };
        };
      },
    });
    const failing = createAuth(failingDb, env);
    const old = await signIn(nativeClientId);
    const current = await refreshed(nativeClientId, old);

    // The HTTP server answers a 500 for it.
    await expect(signOut(current.refresh_token, failing)).rejects.toThrow(
      'The window could not be closed.',
    );

    expect(refusedUpdates).toBe(1);
    // Closing comes first: the window is still there, and so is the token it belongs to.
    expect((await rowOf(old)).rotationReplayExpiresAt).not.toBeNull();
    expect((await rowOf(current.refresh_token)).revoked).toBeNull();
  });

  it('#901 TC6 a second device of the same person keeps its window when the first signs out', async () => {
    const firstDevice = await refreshed(nativeClientId, await signIn(nativeClientId));
    const secondOld = await signIn(nativeClientId);
    const secondDevice = await refreshed(nativeClientId, secondOld);

    expect((await signOut(firstDevice.refresh_token)).status).toBe(200);

    const again = await refreshed(nativeClientId, secondOld);
    expect(again.refresh_token).toBe(secondDevice.refresh_token);
  });
});
