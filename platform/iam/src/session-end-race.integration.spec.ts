import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { createAuth, type IamAuth } from './auth.js';
import type { IamDatabase } from './db.js';
import { endSessionsOnDevice } from './device-sessions.js';
import { ensureNativeClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice, revokeDevice, type FloorDevice } from './floor-device.js';
import { openIntegrationDatabase } from './integration-database.js';
import { provisionLogin } from './login.js';
import { endSessions, revokeOtherSessions, revokeUser, storedRefreshToken } from './revoke-user.js';
import { login, oauthRefreshToken, organization, session } from './schema.js';

const origin = 'http://127.0.0.1:4102';
const audience = 'http://localhost:3000';
const clientId = 'loomtiq-field';

/** Work still going after this long is taken to wait for a lock. */
const LOCK_WAIT_MS = 500;
/** Work that waits for no lock is done well within this, also on a busy machine. */
const UNBLOCKED_MS = 10_000;

interface SignIn {
  sessionId: string;
  sessionToken: string;
  refreshToken: string;
}

const isDoneWithin = (work: Promise<unknown>, timeoutMs: number): Promise<boolean> =>
  Promise.race([
    work.then(
      () => true,
      () => true,
    ),
    delay(timeoutMs, false),
  ]);

describe('a token stored while its session ends (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    const env = loadEnv({
      NODE_ENV: 'development',
      IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      IAM_BASE_URL: origin,
      IAM_API_AUDIENCE: audience,
      IAM_DISPLAY_NAME: 'loomtiq',
      IAM_WEB_CLIENT_ID: 'loomtiq-web',
      IAM_WEB_REDIRECT_URIS: `${origin}/oidc-callback`,
      IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${origin}/signed-out`,
      IAM_NATIVE_CLIENT_ID: clientId,
      IAM_NATIVE_REDIRECT_URIS: 'com.loomtiq.field:/oauth/callback',
      IAM_TRUSTED_ORIGINS: origin,
      IAM_TRUSTED_PROXY_HOPS: '0',
      IAM_SEED_LOGIN_ID: 'EMP-0001',
      IAM_SEED_PASSWORD: 'local-dev-password',
      IAM_SEED_ORG_SLUG: 'dev',
    });
    auth = createAuth(db, env);
    await ensureNativeClient(auth, env);
  });

  afterAll(() => close());

  beforeEach(async () => {
    organizationId = randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: `Session end race ${organizationId}`,
      slug: `session-end-race-${organizationId}`,
      createdAt: new Date(),
    });
  });

  afterEach(async () => {
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  async function makeUser(): Promise<string> {
    const { userId } = await provisionLogin(
      { auth, db },
      { organizationId, loginId: `SR-${randomUUID()}`, name: 'Asha' },
      { password: 'the-password-1', mustChange: false, temporaryExpiresAt: null },
    );
    return userId;
  }

  async function makeDevice(): Promise<FloorDevice> {
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    return device;
  }

  /** Stores a refresh token as the provider does, and returns it as the app holds it. */
  async function storeToken(
    executor: Pick<IamDatabase, 'insert'>,
    userId: string,
    sessionId: string,
  ): Promise<string> {
    const refreshToken = randomUUID();
    await executor.insert(oauthRefreshToken).values({
      token: storedRefreshToken(refreshToken),
      clientId,
      sessionId,
      userId,
      authorizationCodeId: randomUUID(),
      resources: [audience],
      scopes: ['openid', 'offline_access'],
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    return refreshToken;
  }

  async function signIn(userId: string, deviceId?: string): Promise<SignIn> {
    const ctx = await auth.$context;
    const created = await ctx.internalAdapter.createSession(
      userId,
      false,
      deviceId ? { deviceId } : {},
      true,
    );
    return {
      sessionId: created.id,
      sessionToken: created.token,
      refreshToken: await storeToken(db, userId, created.id),
    };
  }

  /** The sessions and stored refresh tokens a user has left. A token that lost its session counts. */
  async function leftOf(userId: string): Promise<{ sessions: string[]; tokens: string[] }> {
    const sessions = await db.select().from(session).where(eq(session.userId, userId));
    const tokens = await db
      .select()
      .from(oauthRefreshToken)
      .where(eq(oauthRefreshToken.userId, userId));
    return { sessions: sessions.map((row) => row.id), tokens: tokens.map((row) => row.token) };
  }

  const nothing = { sessions: [], tokens: [] };

  /** A token that cannot be stored without its session is a 500, as the HTTP server answers it. */
  const refresh = (refreshToken: string): Promise<Response> =>
    auth
      .handler(
        new Request(`${origin}/api/auth/oauth2/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: clientId,
            refresh_token: refreshToken,
            resource: audience,
          }).toString(),
        }),
      )
      .catch((error: unknown) => {
        expect(error).toMatchObject({ cause: { code: '23503' } });
        return new Response(null, { status: 500 });
      });

  /** Ends the session while another connection has stored a token for it and not committed yet. */
  async function endDuringStore(
    userId: string,
    sessionId: string,
    end: () => Promise<unknown>,
  ): Promise<void> {
    let ending: Promise<unknown> = Promise.resolve();
    await db.transaction(async (storing) => {
      await storeToken(storing, userId, sessionId);
      ending = end();
      expect(await isDoneWithin(ending, LOCK_WAIT_MS)).toBe(false);
    });
    await ending;
  }

  /** Ends the person's other sessions while a token is stored for `other`: a new sign-in is kept. */
  async function expectOnlyKeptAfterRevoke(userId: string, other: SignIn): Promise<void> {
    const kept = await signIn(userId);

    await endDuringStore(userId, other.sessionId, () =>
      revokeOtherSessions({ db }, userId, kept.refreshToken),
    );

    expect(await leftOf(userId)).toEqual({
      sessions: [kept.sessionId],
      tokens: [storedRefreshToken(kept.refreshToken)],
    });
  }

  async function expectUsedUp(refreshToken: string): Promise<void> {
    const [presented] = await db
      .select({ revoked: oauthRefreshToken.revoked })
      .from(oauthRefreshToken)
      .where(eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)));
    expect(presented?.revoked).toBeInstanceOf(Date);
  }

  /**
   * Refreshes for real while `end` is under way: the provider has used up the old token and is about
   * to store the new one when the session goes. `end` runs in the transaction that holds the session.
   */
  async function refreshDuringEnd(
    signedIn: SignIn,
    end: (tx: Parameters<Parameters<IamDatabase['transaction']>[0]>[0]) => Promise<unknown>,
  ): Promise<Response> {
    let refreshing: Promise<Response> | undefined;
    await db.transaction(async (ending) => {
      await ending
        .select({ id: session.id })
        .from(session)
        .where(eq(session.id, signedIn.sessionId))
        .for('update');
      refreshing = refresh(signedIn.refreshToken);
      await vi.waitFor(() => expectUsedUp(signedIn.refreshToken), UNBLOCKED_MS);
      expect(await isDoneWithin(refreshing, LOCK_WAIT_MS)).toBe(false);
      await end(ending);
    });
    if (!refreshing) {
      throw new Error('The refresh was not sent.');
    }
    return refreshing;
  }

  /** The app gets no token now, and its next try tells it that it is signed out. */
  async function expectSignedOut(answer: Response, refreshToken: string): Promise<void> {
    expect(answer.status).toBe(500);
    const nextTry = await refresh(refreshToken);
    expect(nextTry.status).toBe(400);
    expect(await nextTry.json()).toMatchObject({ error: 'invalid_grant' });
  }

  it('#972 TC1 a token stored just before Better Auth ends its session goes with the session', async () => {
    const userId = await makeUser();
    const { sessionId, sessionToken } = await signIn(userId);
    const ctx = await auth.$context;

    await endDuringStore(userId, sessionId, () => ctx.internalAdapter.deleteSession(sessionToken));

    expect(await leftOf(userId)).toEqual(nothing);
  });

  it('#972 TC1 a token stored after its session ended is refused', async () => {
    const userId = await makeUser();
    const { sessionId } = await signIn(userId);
    let storing: Promise<unknown> = Promise.resolve();

    await db.transaction(async (ending) => {
      expect(await endSessions(ending, [sessionId])).toBe(1);
      storing = storeToken(db, userId, sessionId).then(
        () => 'stored',
        (error: unknown) => error,
      );
      expect(await isDoneWithin(storing, LOCK_WAIT_MS)).toBe(false);
    });

    expect(await storing).toMatchObject({ cause: { code: '23503' } });
    expect(await leftOf(userId)).toEqual(nothing);
  });

  it('#972 TC1 a refresh in flight when its session ends gives the app no tokens', async () => {
    const userId = await makeUser();
    const signedIn = await signIn(userId);

    const answer = await refreshDuringEnd(signedIn, (tx) => endSessions(tx, [signedIn.sessionId]));

    expect(await leftOf(userId)).toEqual(nothing);
    await expectSignedOut(answer, signedIn.refreshToken);
  });

  it('#972 TC1 ending the other sessions leaves no token stored meanwhile, and keeps the kept one', async () => {
    const userId = await makeUser();
    await expectOnlyKeptAfterRevoke(userId, await signIn(userId));
  });

  it('#972 TC1 revoking a user leaves no token stored meanwhile', async () => {
    const userId = await makeUser();
    const { sessionId } = await signIn(userId);

    await endDuringStore(userId, sessionId, () => revokeUser({ db }, userId));

    expect(await leftOf(userId)).toEqual(nothing);
  });

  it('#972 TC2 a token stored just before its floor device is revoked goes with the session', async () => {
    const userId = await makeUser();
    const device = await makeDevice();
    const { sessionId } = await signIn(userId, device.id);

    await endDuringStore(userId, sessionId, () =>
      revokeDevice(db, {
        organizationId,
        id: device.id,
        expectedVersion: device.version,
        revokedBy: 'admin-1',
      }),
    );

    expect(await leftOf(userId)).toEqual(nothing);
  });

  it('#972 TC2 a refresh in flight when the sessions of its device end gives the app no tokens', async () => {
    const userId = await makeUser();
    const device = await makeDevice();
    const signedIn = await signIn(userId, device.id);

    const answer = await refreshDuringEnd(signedIn, (tx) =>
      endSessionsOnDevice(tx, { organizationId, deviceId: device.id }),
    );

    expect(await leftOf(userId)).toEqual(nothing);
    await expectSignedOut(answer, signedIn.refreshToken);
  });

  it('#972 TC3 while one device session ends, other people and devices end theirs and refresh', async () => {
    const userId = await makeUser();
    const device = await makeDevice();
    const otherDevice = await makeDevice();
    const otherUserId = await makeUser();
    await signIn(userId, device.id);
    await signIn(userId, otherDevice.id);
    const otherPerson = await signIn(otherUserId);
    const goesOn = await signIn(otherUserId);
    const ctx = await auth.$context;
    let others: Promise<unknown[]> = Promise.resolve([]);

    await db.transaction(async (ending) => {
      expect(await endSessionsOnDevice(ending, { organizationId, deviceId: device.id })).toBe(1);
      others = Promise.all([
        endSessionsOnDevice(db, { organizationId, deviceId: otherDevice.id }),
        ctx.internalAdapter.deleteSession(otherPerson.sessionToken),
        refresh(goesOn.refreshToken).then((answer) => answer.status),
      ]);
      expect(await isDoneWithin(others, UNBLOCKED_MS)).toBe(true);
    });

    expect(await others).toEqual([1, undefined, 200]);
    expect(await leftOf(userId)).toEqual(nothing);
    expect((await leftOf(otherUserId)).sessions).toEqual([goesOn.sessionId]);
  });

  /** A sign-in whose session has expired, after Better Auth has come across it. */
  async function signInWithExpiredSession(userId: string): Promise<SignIn> {
    const signedIn = await signIn(userId);
    await db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(session.id, signedIn.sessionId));
    await letLibraryClearSession(signedIn.sessionToken);
    return signedIn;
  }

  /** Better Auth clears an expired session away when it comes across it. */
  async function letLibraryClearSession(sessionToken: string): Promise<void> {
    const ctx = await auth.$context;
    await ctx.internalAdapter.deleteSession(sessionToken);
  }

  it('#976 TC1 revoking a user during a refresh of an expired sign-in leaves no token', async () => {
    const userId = await makeUser();
    const { sessionId } = await signInWithExpiredSession(userId);

    await endDuringStore(userId, sessionId, () => revokeUser({ db }, userId));

    expect(await leftOf(userId)).toEqual(nothing);
  });

  it('#976 TC1 ending the other sessions during a refresh of an expired one leaves only the kept one', async () => {
    const userId = await makeUser();
    await expectOnlyKeptAfterRevoke(userId, await signInWithExpiredSession(userId));
  });

  it('#976 TC2 an expired session stays while its refresh token lives, and the token still refreshes', async () => {
    const userId = await makeUser();
    const { sessionId, refreshToken } = await signInWithExpiredSession(userId);

    expect((await leftOf(userId)).sessions).toEqual([sessionId]);
    expect((await refresh(refreshToken)).status).toBe(200);
  });

  it('#976 TC2 an expired session stays while a refresh has used up its only token', async () => {
    const userId = await makeUser();
    const { sessionId, sessionToken, refreshToken } = await signInWithExpiredSession(userId);
    await db
      .update(oauthRefreshToken)
      .set({ revoked: new Date() })
      .where(eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)));

    await letLibraryClearSession(sessionToken);

    expect((await leftOf(userId)).sessions).toEqual([sessionId]);
  });

  it('#976 TC3 an expired session goes once its refresh tokens have expired too', async () => {
    const userId = await makeUser();
    const { sessionId, sessionToken, refreshToken } = await signInWithExpiredSession(userId);
    expect((await leftOf(userId)).sessions).toEqual([sessionId]);
    await db
      .update(oauthRefreshToken)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)));

    await letLibraryClearSession(sessionToken);

    expect((await leftOf(userId)).sessions).toEqual([]);
  });

  it('#976 TC4 revoking a user ends expired and live sign-ins, and leaves other people alone', async () => {
    const userId = await makeUser();
    await signInWithExpiredSession(userId);
    await signIn(userId);
    const otherUserId = await makeUser();
    const other = await signIn(otherUserId);

    await revokeUser({ db }, userId);

    expect(await leftOf(userId)).toEqual(nothing);
    expect(await leftOf(otherUserId)).toEqual({
      sessions: [other.sessionId],
      tokens: [storedRefreshToken(other.refreshToken)],
    });
  });

  it('#976 TC4 two revokes of one person run one after the other', async () => {
    const userId = await makeUser();
    const { refreshToken } = await signIn(userId);
    await signIn(userId);
    let revoking: Promise<unknown> = Promise.resolve();

    await db.transaction(async (otherRevoke) => {
      await otherRevoke.select().from(login).where(eq(login.userId, userId)).for('update');
      revoking = Promise.all([
        revokeUser({ db }, userId),
        revokeOtherSessions({ db }, userId, refreshToken),
      ]);
      expect(await isDoneWithin(revoking, LOCK_WAIT_MS)).toBe(false);
      expect((await leftOf(userId)).sessions).toHaveLength(2);
    });

    await revoking;
    expect(await leftOf(userId)).toEqual(nothing);
  });
});
