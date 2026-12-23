import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { eq } from 'drizzle-orm';
import { addOrganizationHost } from './host.js';
import { loadEnv } from './env.js';
import { ensureDatabase } from './ensure-database.sql-escape.js';
import { provisionLogin, type Iam } from './login.js';
import { passwordChangedAt, rememberPassword } from './password-history.js';
import { countOtherSessions, endOtherSessions, endSignIns } from './revoke-user.js';
import { oauthAccessToken, oauthRefreshToken, organization, session } from './schema.js';
import { startIam, type RunningIam } from './server.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

const secret = 'local-only-iam-secret-change-me-now';
const stored = (raw: string) => createHash('sha256').update(raw).digest('base64url');

describe('the profile reads: password changed and other sessions (integration)', () => {
  let stopDatabase: (() => Promise<void>) | undefined;
  let running: RunningIam;
  let iam: Iam;
  const stamp = Date.now().toString(36);
  let counter = 0;

  beforeAll(async () => {
    const database = await openDatabase();
    const port = await freePort();
    const connect = `http://127.0.0.1:${port}`;
    running = await startIam(
      loadEnv({
        NODE_ENV: 'development',
        IAM_PORT: String(port),
        IAM_DATABASE_URL: database.url,
        BETTER_AUTH_SECRET: secret,
        IAM_BASE_URL: connect,
        IAM_WEB_CLIENT_ID: 'loomtiq-web',
        IAM_DISPLAY_NAME: 'loomtiq',
        IAM_WEB_REDIRECT_URIS: `${connect}/oidc-callback`,
        IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${connect}/signed-out`,
        IAM_API_AUDIENCE: 'http://localhost:3000',
        IAM_TRUSTED_ORIGINS: connect,
        IAM_TRUSTED_PROXY_HOPS: '0',
        IAM_SEED_LOGIN_ID: 'EMP-0001',
        IAM_SEED_HOSTS: '127.0.0.1',
        IAM_SEED_PASSWORD: 'seed-password',
        IAM_SEED_ORG_SLUG: 'demo',
        IAM_SEED_ORG_NAME: 'Demo',
      }),
    );
    iam = { auth: running.auth, db: running.db };
    stopDatabase = database.stop;
  });

  afterAll(async () => {
    await running?.close();
    await stopDatabase?.();
  });

  async function makeCustomer(): Promise<string> {
    counter += 1;
    const id = randomUUID();
    await running.db.insert(organization).values({
      id,
      name: `Customer ${counter}`,
      slug: `own-${counter}-${stamp}`,
      createdAt: new Date(),
    });
    await addOrganizationHost(running.db, id, `o${counter}-${stamp}.example.test`);
    return id;
  }

  async function makeUser(organizationId: string): Promise<string> {
    counter += 1;
    const { userId } = await provisionLogin(
      iam,
      { organizationId, loginId: `OWN-${counter}-${stamp}`, name: `User ${counter}` },
      { password: 'the-password-1', mustChange: false, temporaryExpiresAt: null },
    );
    return userId;
  }

  /** One sign-in: an IAM session and the refresh token issued with it. */
  async function signIn(
    userId: string,
    raw: string,
    token: {
      expiresAt?: Date | null;
      revoked?: Date | null;
      authorizationCodeId?: string;
    } = {},
  ): Promise<string> {
    const ctx = await running.auth.$context;
    const created = await ctx.internalAdapter.createSession(userId);
    await running.db.insert(oauthRefreshToken).values({
      token: stored(raw),
      clientId: 'loomtiq-web',
      sessionId: created.id,
      scopes: ['openid', 'offline_access'],
      userId,
      createdAt: new Date(),
      expiresAt: token.expiresAt === undefined ? new Date(Date.now() + 3_600_000) : token.expiresAt,
      revoked: token.revoked ?? null,
      authorizationCodeId: token.authorizationCodeId,
    });
    return created.id;
  }

  /** An access token issued from the sign-in that holds `raw`. */
  async function issueAccessToken(userId: string, raw: string): Promise<void> {
    const [refresh] = await running.db
      .select({ id: oauthRefreshToken.id })
      .from(oauthRefreshToken)
      .where(eq(oauthRefreshToken.token, stored(raw)));
    await running.db.insert(oauthAccessToken).values({
      token: `access-${raw}`,
      clientId: 'loomtiq-web',
      userId,
      refreshId: refresh?.id,
      scopes: ['openid'],
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
  }

  describe('passwordChangedAt', () => {
    it('is null when the history is empty', async () => {
      const organizationId = await makeCustomer();
      const userId = await makeUser(organizationId);
      expect(await passwordChangedAt(running.db, { userId, organizationId })).toBeNull();
    });

    it('is the time of the newest entry in the history', async () => {
      const organizationId = await makeCustomer();
      const userId = await makeUser(organizationId);
      const older = new Date('2026-03-01T08:00:00.000Z');
      const newer = new Date('2026-05-02T09:30:00.000Z');
      for (const at of [newer, older]) {
        await rememberPassword(running.db, {
          userId,
          organizationId,
          hash: `h-${+at}`,
          count: 5,
          at,
        });
      }
      expect(await passwordChangedAt(running.db, { userId, organizationId })).toEqual(newer);
    });

    it("never reads another organisation's history", async () => {
      const organizationId = await makeCustomer();
      const otherOrganization = await makeCustomer();
      const userId = await makeUser(organizationId);
      await rememberPassword(running.db, {
        userId,
        organizationId,
        hash: 'h-1',
        count: 5,
        at: new Date('2026-04-01T00:00:00.000Z'),
      });
      expect(
        await passwordChangedAt(running.db, { userId, organizationId: otherOrganization }),
      ).toBeNull();
    });
  });

  describe('other sessions', () => {
    it('counts the live tokens that end would end, leaving out the kept one and browser-held ones', async () => {
      const organizationId = await makeCustomer();
      const userId = await makeUser(organizationId);
      const keptSession = await signIn(userId, `mine-${stamp}`);
      await signIn(userId, `browser-${stamp}`);
      await signIn(userId, `field-${stamp}`);
      await signIn(userId, `expired-${stamp}`, { expiresAt: new Date(Date.now() - 1_000) });
      await signIn(userId, `rotated-${stamp}`, { revoked: new Date() });
      const input = {
        organizationId,
        userId,
        keepRefreshToken: `mine-${stamp}`,
        browserRefreshTokens: [`browser-${stamp}`],
      };
      expect(await countOtherSessions(iam, input)).toBe(1);
      const ended = await endOtherSessions(iam, input);
      expect(ended.endedRefreshTokenIds).toHaveLength(1);
      // Every other token ends, the browser-held one too; only the kept sign-in is left.
      const tokens = await running.db
        .select({ token: oauthRefreshToken.token })
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.userId, userId));
      expect(tokens.map((row) => row.token)).toEqual([stored(`mine-${stamp}`)]);
      const sessions = await running.db
        .select({ id: session.id })
        .from(session)
        .where(eq(session.userId, userId));
      expect(sessions.map((row) => row.id)).toEqual([keptSession]);
      expect(await countOtherSessions(iam, input)).toBe(0);
    });

    it('counts and ends every live token when the kept one is unknown, as the end does', async () => {
      const organizationId = await makeCustomer();
      const userId = await makeUser(organizationId);
      await signIn(userId, `a-${stamp}`);
      await signIn(userId, `b-${stamp}`);
      const input = {
        organizationId,
        userId,
        keepRefreshToken: `not-a-token-${stamp}`,
        browserRefreshTokens: [],
      };
      expect(await countOtherSessions(iam, input)).toBe(2);
      expect((await endOtherSessions(iam, input)).endedRefreshTokenIds).toHaveLength(2);
      expect(
        await running.db
          .select()
          .from(oauthRefreshToken)
          .where(eq(oauthRefreshToken.userId, userId)),
      ).toEqual([]);
    });

    it('neither counts nor ends a user of another organisation', async () => {
      const organizationId = await makeCustomer();
      const otherOrganization = await makeCustomer();
      const userId = await makeUser(organizationId);
      await signIn(userId, `x-${stamp}`);
      const input = {
        organizationId: otherOrganization,
        userId,
        keepRefreshToken: null,
        browserRefreshTokens: [],
      };
      expect(await countOtherSessions(iam, input)).toBe(0);
      expect((await endOtherSessions(iam, input)).endedRefreshTokenIds).toEqual([]);
      expect(
        await running.db
          .select()
          .from(oauthRefreshToken)
          .where(eq(oauthRefreshToken.userId, userId)),
      ).toHaveLength(1);
    });
  });

  describe('ending named sign-ins', () => {
    it('#146 TC1 ends the named refresh tokens and their access tokens, and keeps the rest', async () => {
      const organizationId = await makeCustomer();
      const userId = await makeUser(organizationId);
      const sessionIds = [
        await signIn(userId, `old-${stamp}`),
        await signIn(userId, `new-${stamp}`),
      ];
      await issueAccessToken(userId, `old-${stamp}`);
      await issueAccessToken(userId, `new-${stamp}`);
      await endSignIns(iam, { organizationId, userId, refreshTokens: [`old-${stamp}`] });
      const refresh = await running.db
        .select({ token: oauthRefreshToken.token })
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.userId, userId));
      expect(refresh.map((row) => row.token)).toEqual([stored(`new-${stamp}`)]);
      const access = await running.db
        .select({ token: oauthAccessToken.token })
        .from(oauthAccessToken)
        .where(eq(oauthAccessToken.userId, userId));
      expect(access.map((row) => row.token)).toEqual([`access-new-${stamp}`]);
      const sessions = await running.db
        .select({ id: session.id })
        .from(session)
        .where(eq(session.userId, userId));
      expect(sessions.map((row) => row.id).sort()).toEqual([...sessionIds].sort());
    });

    it('#973 TC2 ends the token that replaced the named one, and no other sign-in', async () => {
      const organizationId = await makeCustomer();
      const userId = await makeUser(organizationId);
      const code = `code-${stamp}`;
      await signIn(userId, `used-${stamp}`, { revoked: new Date(), authorizationCodeId: code });
      await signIn(userId, `unseen-${stamp}`, { authorizationCodeId: code });
      await signIn(userId, `elsewhere-${stamp}`, { authorizationCodeId: `other-${code}` });
      await issueAccessToken(userId, `unseen-${stamp}`);

      await endSignIns(iam, { organizationId, userId, refreshTokens: [`used-${stamp}`] });

      const refresh = await running.db
        .select({ token: oauthRefreshToken.token })
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.userId, userId));
      expect(refresh.map((row) => row.token)).toEqual([stored(`elsewhere-${stamp}`)]);
      expect(
        await running.db.select().from(oauthAccessToken).where(eq(oauthAccessToken.userId, userId)),
      ).toEqual([]);
    });

    it('#146 TC2 leaves a user of another organisation alone', async () => {
      const organizationId = await makeCustomer();
      const otherOrganization = await makeCustomer();
      const userId = await makeUser(organizationId);
      await signIn(userId, `other-organisation-${stamp}`);
      await issueAccessToken(userId, `other-organisation-${stamp}`);
      await endSignIns(iam, {
        organizationId: otherOrganization,
        userId,
        refreshTokens: [`other-organisation-${stamp}`],
      });
      expect(
        await running.db
          .select()
          .from(oauthRefreshToken)
          .where(eq(oauthRefreshToken.userId, userId)),
      ).toHaveLength(1);
      expect(
        await running.db.select().from(oauthAccessToken).where(eq(oauthAccessToken.userId, userId)),
      ).toHaveLength(1);
    });
  });
});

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

async function openDatabase(): Promise<{ url: string; stop: () => Promise<void> }> {
  const adminUrl = externalAdminUrl(process.env);
  if (adminUrl) {
    return {
      url: await ensureDatabase(adminUrl, testDatabaseName(process.env)),
      stop: async () => undefined,
    };
  }
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase(testDatabaseName(process.env))
    .withUsername('iam')
    .withPassword('iam')
    .start();
  return { url: container.getConnectionUri(), stop: async () => void (await container.stop()) };
}
