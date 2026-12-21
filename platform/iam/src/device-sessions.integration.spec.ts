import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createAuth, type IamAuth } from './auth.js';
import type { IamDatabase } from './db.js';
import { endSessionsOnDevice } from './device-sessions.js';
import { loadEnv } from './env.js';
import { ensureWebClient } from './ensure-client.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { openIntegrationDatabase } from './integration-database.js';
import { addOrganizationHost } from './host.js';
import { provisionLogin } from './login.js';
import { oauthAccessToken, oauthRefreshToken, organization, session } from './schema.js';

const secret = 'local-only-iam-secret-change-me-now';
const password = 'the-password-1';
const origin = 'http://127.0.0.1:4100';

describe('sessions on a floor device (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;
  let host: string;

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    const env = loadEnv({
      NODE_ENV: 'development',
      IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
      BETTER_AUTH_SECRET: secret,
      IAM_BASE_URL: origin,
      IAM_WEB_CLIENT_ID: 'loomtiq-web',
      IAM_DISPLAY_NAME: 'loomtiq',
      IAM_WEB_REDIRECT_URIS: `${origin}/oidc-callback`,
      IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${origin}/signed-out`,
      IAM_API_AUDIENCE: 'http://localhost:3000',
      IAM_TRUSTED_ORIGINS: origin,
      IAM_TRUSTED_PROXY_HOPS: '0',
      IAM_SEED_LOGIN_ID: 'EMP-0001',
      IAM_SEED_PASSWORD: 'local-dev-password',
      IAM_SEED_ORG_SLUG: 'dev',
    });
    auth = createAuth(db, env);
    // The tokens made below belong to this client.
    await ensureWebClient(auth, env);
  });

  afterAll(() => close());

  beforeEach(async () => {
    organizationId = randomUUID();
    host = `${organizationId}.example.test`;
    await db.insert(organization).values({
      id: organizationId,
      name: `Device sessions ${organizationId}`,
      slug: `device-sessions-${organizationId}`,
      createdAt: new Date(),
    });
    await addOrganizationHost(db, organizationId, host);
  });

  afterEach(async () => {
    // The cascade removes the organisation's devices and logins; the users' sessions go with them.
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  async function makeUser(): Promise<{ userId: string; loginId: string }> {
    const loginId = `DS-${randomUUID()}`;
    const { userId } = await provisionLogin(
      { auth, db },
      { organizationId, loginId, name: 'Asha' },
      { password, mustChange: false, temporaryExpiresAt: null },
    );
    return { userId, loginId };
  }

  async function makeDevice(): Promise<string> {
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    return device.id;
  }

  /** A session made the way the floor sign-in makes it, with a refresh token and an access token. */
  async function signInOnDevice(
    userId: string,
    deviceId: string | null,
  ): Promise<{ sessionId: string; sessionToken: string; refreshId: string; accessId: string }> {
    const ctx = await auth.$context;
    const created = await ctx.internalAdapter.createSession(
      userId,
      false,
      deviceId ? { deviceId } : {},
      true,
    );
    const [refresh] = await db
      .insert(oauthRefreshToken)
      .values({
        token: `refresh-${randomUUID()}`,
        clientId: 'loomtiq-web',
        sessionId: created.id,
        scopes: ['openid'],
        userId,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 3_600_000),
      })
      .returning({ id: oauthRefreshToken.id });
    const [access] = await db
      .insert(oauthAccessToken)
      .values({
        token: `access-${randomUUID()}`,
        clientId: 'loomtiq-web',
        userId,
        sessionId: created.id,
        refreshId: refresh?.id,
        scopes: ['openid'],
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 3_600_000),
      })
      .returning({ id: oauthAccessToken.id });
    if (!refresh || !access) {
      throw new Error('The test tokens were not saved.');
    }
    return {
      sessionId: created.id,
      sessionToken: created.token,
      refreshId: refresh.id,
      accessId: access.id,
    };
  }

  async function liveRows(ids: { sessionId: string; refreshId: string; accessId: string }) {
    const [sessions, refreshes, accesses] = await Promise.all([
      db.select().from(session).where(eq(session.id, ids.sessionId)),
      db.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.id, ids.refreshId)),
      db.select().from(oauthAccessToken).where(eq(oauthAccessToken.id, ids.accessId)),
    ]);
    return { sessions: sessions.length, refreshes: refreshes.length, accesses: accesses.length };
  }

  const ended = { sessions: 0, refreshes: 0, accesses: 0 };
  const kept = { sessions: 1, refreshes: 1, accesses: 1 };

  /** Posts to a Better Auth route as a browser at the customer's host would. */
  const post = (path: string, body: Record<string, unknown>, cookie = ''): Promise<Response> =>
    auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, host, cookie },
        body: JSON.stringify(body),
      }),
    );

  /** Signs in at the real employee-code endpoint; the body may carry more than the endpoint reads. */
  async function employeeCodeSignIn(loginId: string, extra: Record<string, unknown>) {
    const response = await post('/sign-in/employee-code', {
      employeeCode: loginId,
      password,
      ...extra,
    });
    expect(response.status).toBe(200);
    const cookie = response.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');
    const body: { user: { id: string } } = await response.json();
    const [created] = await db.select().from(session).where(eq(session.userId, body.user.id));
    if (!created) {
      throw new Error('The sign-in made no session.');
    }
    return { cookie, created };
  }

  it('IAM-D05 TC1 holds the device id on a device session and none on an employee-code session', async () => {
    const { userId } = await makeUser();
    const deviceId = await makeDevice();
    const { sessionId } = await signInOnDevice(userId, deviceId);
    const [onDevice] = await db.select().from(session).where(eq(session.id, sessionId));
    expect(onDevice?.deviceId).toBe(deviceId);

    const person = await makeUser();
    const byCode = await employeeCodeSignIn(person.loginId, {});
    expect(byCode.created.deviceId).toBeNull();
  });

  it('IAM-D05 TC2 ends both sessions on a device with their tokens', async () => {
    const { userId } = await makeUser();
    const deviceId = await makeDevice();
    const first = await signInOnDevice(userId, deviceId);
    const second = await signInOnDevice((await makeUser()).userId, deviceId);

    expect(await endSessionsOnDevice(db, { organizationId, deviceId })).toBe(2);

    expect(await liveRows(first)).toEqual(ended);
    expect(await liveRows(second)).toEqual(ended);
  });

  it('IAM-D05 TC3 leaves a session on another device untouched', async () => {
    const { userId } = await makeUser();
    const deviceId = await makeDevice();
    const otherDeviceId = await makeDevice();
    await signInOnDevice(userId, deviceId);
    const other = await signInOnDevice(userId, otherDeviceId);
    const noDevice = await signInOnDevice(userId, null);

    await endSessionsOnDevice(db, { organizationId, deviceId });

    expect(await liveRows(other)).toEqual(kept);
    expect(await liveRows(noDevice)).toEqual(kept);
  });

  it('IAM-D05 TC4 keeps the session named as the exception, with its tokens', async () => {
    const { userId } = await makeUser();
    const deviceId = await makeDevice();
    const previous = await signInOnDevice(userId, deviceId);
    const current = await signInOnDevice(userId, deviceId);

    expect(
      await endSessionsOnDevice(db, {
        organizationId,
        deviceId,
        exceptSessionId: current.sessionId,
      }),
    ).toBe(1);

    expect(await liveRows(previous)).toEqual(ended);
    expect(await liveRows(current)).toEqual(kept);
  });

  it('IAM-D05 TC5 ends the sessions of a device when it is revoked', async () => {
    const { userId } = await makeUser();
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    const onDevice = await signInOnDevice(userId, device.id);
    const elsewhere = await signInOnDevice(userId, await makeDevice());

    const result = await revokeDevice(db, {
      organizationId,
      id: device.id,
      expectedVersion: device.version,
      revokedBy: 'admin-1',
    });

    expect(result).not.toBe('conflict');
    expect(await liveRows(onDevice)).toEqual(ended);
    expect(await liveRows(elsewhere)).toEqual(kept);
  });

  it('IAM-D05 TC5 ends sessions again when revoke is repeated on a revoked device', async () => {
    const { userId } = await makeUser();
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    const input = {
      organizationId,
      id: device.id,
      expectedVersion: device.version,
      revokedBy: 'admin-1',
    };
    await revokeDevice(db, input);
    const late = await signInOnDevice(userId, device.id);

    await revokeDevice(db, input);

    expect(await liveRows(late)).toEqual(ended);
  });

  it('IAM-D05 TC5 ends no session when the revoke is refused as stale', async () => {
    const { userId } = await makeUser();
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    const onDevice = await signInOnDevice(userId, device.id);

    const result = await revokeDevice(db, {
      organizationId,
      id: device.id,
      expectedVersion: device.version + 5,
      revokedBy: 'admin-1',
    });

    expect(result).toBe('conflict');
    expect(await liveRows(onDevice)).toEqual(kept);
  });

  it('IAM-D05 TC2 leaves the device alone when the organisation is another one', async () => {
    const { userId } = await makeUser();
    const deviceId = await makeDevice();
    const onDevice = await signInOnDevice(userId, deviceId);

    expect(await endSessionsOnDevice(db, { organizationId: randomUUID(), deviceId })).toBe(0);

    expect(await liveRows(onDevice)).toEqual(kept);
  });

  it('IAM-D05 TC5 leaves no token when Better Auth deletes a device session itself', async () => {
    const { userId } = await makeUser();
    const deviceId = await makeDevice();
    const onDevice = await signInOnDevice(userId, deviceId);
    const ctx = await auth.$context;

    await ctx.internalAdapter.deleteSession(onDevice.sessionToken);

    expect(await liveRows(onDevice)).toEqual(ended);
  });

  it('#969 TC1 TC2 ending a session that is on no device deletes its tokens and leaves the other session of the person', async () => {
    const { userId } = await makeUser();
    const endedSession = await signInOnDevice(userId, null);
    const otherSession = await signInOnDevice(userId, null);
    const ctx = await auth.$context;

    await ctx.internalAdapter.deleteSession(endedSession.sessionToken);

    expect(await liveRows(endedSession)).toEqual(ended);
    expect(await liveRows(otherSession)).toEqual(kept);
  });

  it('IAM-D05 TC6 ignores a device id in a client request body', async () => {
    const forgedDeviceId = await makeDevice();
    const person = await makeUser();
    // This half cannot prove `input: false` by itself: the sign-in endpoint never reads the field.
    const { cookie, created } = await employeeCodeSignIn(person.loginId, {
      deviceId: forgedDeviceId,
    });
    expect(created.deviceId).toBeNull();

    // Better Auth's own route that writes extra session fields from the body. It may refuse a body
    // with nothing it accepts; either way the column must stay empty.
    const update = await post('/update-session', { deviceId: forgedDeviceId }, cookie);
    expect(update.status).toBe(400);
    expect(await update.json()).toMatchObject({ code: 'FIELD_NOT_ALLOWED' });

    const [after] = await db.select().from(session).where(eq(session.id, created.id));
    expect(after?.deviceId).toBeNull();
  });
});
