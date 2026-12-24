import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { issueBadge } from './badge.js';
import { PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice, readDevice, revokeDevice } from './floor-device.js';
import { readPinChangeTicket } from './floor-pin-ticket.js';
import { openIntegrationDatabase } from './integration-database.js';
import { disableLogin } from './login.js';
import { observeHashChecks } from './password-hash.js';
import { issuePin } from './pin.js';
import { savePolicyLevel } from './policy.js';
import { storedRefreshToken } from './revoke-user.js';
import {
  login,
  member,
  oauthRefreshToken,
  organization,
  pinCredential,
  session,
  signInAttempt,
  user,
} from './schema.js';

const issuerOrigin = 'http://127.0.0.1:4103';
const apiAudience = 'http://localhost:3000';
const fieldClientId = 'loomtiq-field';
const fieldRedirect = 'com.loomtiq.field:/oauth/callback';
const webClient = { id: 'loomtiq-web', redirect: `${issuerOrigin}/oidc-callback` };
const SCRYPT_TEST_TIMEOUT_MS = 60_000;
/** The default `throttle.attempts`: the sixth guess waits. */
const DEFAULT_THROTTLE_ATTEMPTS = 5;

const settings = {
  NODE_ENV: 'test',
  IAM_API_AUDIENCE: apiAudience,
  IAM_BASE_URL: issuerOrigin,
  IAM_TRUSTED_ORIGINS: issuerOrigin,
  IAM_WEB_CLIENT_ID: webClient.id,
  IAM_WEB_REDIRECT_URIS: webClient.redirect,
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${issuerOrigin}/signed-out`,
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
  BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
  IAM_TRUSTED_PROXY_HOPS: '0',
};
const fieldEnv = loadEnv({
  ...settings,
  IAM_NATIVE_CLIENT_ID: fieldClientId,
  IAM_NATIVE_REDIRECT_URIS: fieldRedirect,
});

const redirectAnswer = z.object({ url: z.string() });
const tokenAnswer = z.object({ access_token: z.string(), refresh_token: z.string() });
const errorAnswer = z.object({ code: z.string() });

/** Client addresses unique to this run: attempts outlive it in the shared database. */
const runOctet = 20 + Math.floor(Math.random() * 200);

describe('floor sign-in endpoint (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;
  let addressesUsed = 0;

  const nextAddress = (): string => {
    addressesUsed += 1;
    return `10.${runOctet}.${addressesUsed}.7`;
  };

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    auth = createAuth(db, fieldEnv);
    await ensureWebClient(auth, fieldEnv);
    await ensureNativeClient(auth, fieldEnv);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    organizationId = randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: `Floor sign-in ${organizationId}`,
      slug: `floor-sign-in-${organizationId}`,
      createdAt: new Date(),
    });
  });

  // The cascade removes the organisation's logins, devices, badges and PINs.
  afterEach(async () => {
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  afterAll(() => close());

  /** A floor worker with a login, a PIN they have set, and a badge. */
  async function newWorker() {
    const userId = randomUUID();
    const employeeCode = `FL-${userId.slice(0, 8)}`;
    await db.insert(user).values({ id: userId, name: 'Ravi Kumar', email: `${userId}@x.invalid` });
    await db.insert(login).values({
      userId,
      organizationId,
      loginId: employeeCode,
      loginKey: employeeCode.toLowerCase(),
    });
    // The token's tenant claim reads the membership.
    await db.insert(member).values({ organizationId, userId, createdAt: new Date() });
    const issued = await issuePin(db, { organizationId, userId, issuedBy: 'supervisor-1' });
    await db
      .update(pinCredential)
      .set({ mustChange: false, expiresAt: null })
      .where(eq(pinCredential.userId, userId));
    const badge = await issueBadge(db, { organizationId, userId, issuedBy: 'supervisor-1' });
    return { userId, employeeCode, pin: issued.temporaryPin, badgeToken: badge.qrPayload };
  }

  async function newDevice() {
    const enrolled = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: 'Gate 2',
      enrolledBy: 'supervisor-1',
    });
    return { id: enrolled.device.id, credential: enrolled.credential };
  }

  /** The app's start of the authorisation request: a plain request, PKCE, and the signed query kept. */
  async function startAuthorisation(client = { id: fieldClientId, redirect: fieldRedirect }) {
    const verifier = randomBytes(32).toString('base64url');
    const state = randomUUID();
    const query = new URLSearchParams({
      state,
      client_id: client.id,
      redirect_uri: client.redirect,
      response_type: 'code',
      scope: 'openid offline_access',
      resource: apiAudience,
      prompt: 'login',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    const answer = await auth.handler(
      new Request(`${issuerOrigin}/api/auth/oauth2/authorize?${query.toString()}`),
    );
    // A direct call to the handler may answer with a Location header and no body; over HTTP it is
    // JSON with the URL. Either way the sign-in page's URL holds the signed query.
    const signInPage =
      answer.headers.get('location') ?? redirectAnswer.parse(await answer.json()).url;
    const oauthQuery = new URL(signInPage, issuerOrigin).search.slice(1);
    expect(new URLSearchParams(oauthQuery).get('sig')).toBeTruthy();
    return { oauthQuery, verifier, state };
  }

  /**
   * Runs `between` once, just before the sign-in's session transaction: after the PIN check, so a
   * test can change the world in the gap. The sign-in is the only transaction of the request.
   */
  function runBeforeSessionTransaction(between: () => Promise<unknown>): void {
    const original = db.transaction.bind(db);
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (run, config) => {
      await between();
      return original(run, config);
    });
  }

  async function setThrottleAttempts(attempts: number): Promise<void> {
    const saved = await savePolicyLevel(db, {
      organizationId,
      application: null,
      patch: { 'throttle.attempts': attempts },
      expectedVersion: 0,
      updatedBy: 'supervisor-1',
    });
    expect(saved).not.toBe('conflict');
  }

  /** The check's own attempt row: settled as a delivered success only after a right PIN. */
  const pinWasAccepted = async (deviceId: string, userId: string): Promise<boolean> => {
    const rows = await db
      .select({ deliveredAt: signInAttempt.deliveredAt })
      .from(signInAttempt)
      .where(
        and(
          eq(signInAttempt.deviceId, deviceId),
          eq(signInAttempt.userId, userId),
          eq(signInAttempt.outcome, 'success'),
        ),
      );
    return rows.some((row) => row.deliveredAt !== null);
  };

  const signInFloor = (body: Record<string, unknown>, address = nextAddress(), iam = auth) =>
    iam.handler(
      new Request(`${issuerOrigin}/api/auth/sign-in/floor`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          origin: issuerOrigin,
          [PEER_HEADER]: address,
        },
        body: JSON.stringify(body),
      }),
    );

  const exchangeCode = (code: string, verifier: string, extra: Record<string, string> = {}) =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: fieldClientId,
          redirect_uri: fieldRedirect,
          resource: apiAudience,
          code,
          code_verifier: verifier,
          ...extra,
        }).toString(),
      }),
    );

  const refreshTokens = (refreshToken: string) =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: fieldClientId,
          refresh_token: refreshToken,
          resource: apiAudience,
        }).toString(),
      }),
    );

  /** The custom-scheme redirect of a sign-in answer, checked against the request it finishes. */
  async function codeOf(answer: Response, state: string): Promise<string> {
    expect(answer.status).toBe(200);
    const redirect = new URL(redirectAnswer.parse(await answer.json()).url);
    expect(redirect.href.startsWith(fieldRedirect)).toBe(true);
    expect(redirect.searchParams.get('state')).toBe(state);
    return redirect.searchParams.get('code') ?? '';
  }

  /** The whole app flow: start, floor sign-in by badge, and the code exchange. */
  async function signInWithBadge(
    device: { credential: string },
    worker: { badgeToken: string; pin: string },
  ) {
    const started = await startAuthorisation();
    const answer = await signInFloor({
      deviceCredential: device.credential,
      badgeToken: worker.badgeToken,
      pin: worker.pin,
      oauth_query: started.oauthQuery,
    });
    const exchanged = await exchangeCode(await codeOf(answer, started.state), started.verifier);
    expect(exchanged.status).toBe(200);
    return tokenAnswer.parse(await exchanged.json());
  }

  async function sessionOfRefreshToken(refreshToken: string) {
    const [row] = await db
      .select({ id: session.id, deviceId: session.deviceId })
      .from(oauthRefreshToken)
      .innerJoin(session, eq(session.id, oauthRefreshToken.sessionId))
      .where(eq(oauthRefreshToken.token, storedRefreshToken(refreshToken)));
    return row;
  }

  async function expectGenericRefusal(answer: Response): Promise<void> {
    expect(answer.status).toBe(401);
    expect(errorAnswer.parse(await answer.json()).code).toBe('INVALID_LOGIN');
  }

  /** The cost of every scrypt check started while `run` runs. */
  async function hashCostsDuring(run: () => Promise<void>): Promise<number[]> {
    const costs: number[] = [];
    observeHashChecks((cost) => costs.push(cost));
    try {
      await run();
    } finally {
      observeHashChecks(null);
    }
    return costs;
  }

  it(
    'IAM-F02 TC1 a right badge and PIN on an enrolled device answers the custom-scheme redirect, and the tokens hold the device',
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      const tokens = await signInWithBadge(device, worker);
      expect((await sessionOfRefreshToken(tokens.refresh_token))?.deviceId).toBe(device.id);
      expect((await readDevice(db, organizationId, device.id))?.lastSeenAt).not.toBeNull();
      // The check's own row is delivered already; the floor login waits for the audit log.
      const floorLogins = await db
        .select({ userId: signInAttempt.userId })
        .from(signInAttempt)
        .where(
          and(
            eq(signInAttempt.deviceId, device.id),
            eq(signInAttempt.outcome, 'success'),
            isNull(signInAttempt.deliveredAt),
          ),
        );
      expect(floorLogins).toEqual([{ userId: worker.userId }]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    "IAM-F02 TC2 a second person signing in on the device ends the first person's session and tokens",
    async () => {
      const device = await newDevice();
      const first = await newWorker();
      const second = await newWorker();
      const firstTokens = await signInWithBadge(device, first);
      const firstSession = await sessionOfRefreshToken(firstTokens.refresh_token);
      const secondTokens = await signInWithBadge(device, second);
      const onDevice = await db
        .select({ id: session.id, userId: session.userId })
        .from(session)
        .where(eq(session.deviceId, device.id));
      expect(onDevice.map((row) => row.userId)).toEqual([second.userId]);
      expect(onDevice.map((row) => row.id)).not.toContain(firstSession?.id);
      expect((await refreshTokens(firstTokens.refresh_token)).status).toBe(400);
      expect((await refreshTokens(secondTokens.refresh_token)).status).toBe(200);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 TC3 a revoked or unknown device gets the generic 401 and no PIN is checked',
    async () => {
      const revoked = await newDevice();
      const worker = await newWorker();
      expect(
        await revokeDevice(db, {
          organizationId,
          id: revoked.id,
          expectedVersion: 1,
          revokedBy: 'supervisor-1',
        }),
      ).not.toBe('conflict');
      const started = await startAuthorisation();
      for (const deviceCredential of [revoked.credential, randomBytes(24).toString('base64url')]) {
        const costs = await hashCostsDuring(async () => {
          await expectGenericRefusal(
            await signInFloor({
              deviceCredential,
              badgeToken: worker.badgeToken,
              pin: worker.pin,
              oauth_query: started.oauthQuery,
            }),
          );
        });
        expect(costs).toEqual([]);
      }
      const sessions = await db.select().from(session).where(eq(session.userId, worker.userId));
      expect(sessions).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 TC4 five wrong PINs by badge and by code throttle the sixth attempt on both',
    async () => {
      const worker = await newWorker();
      const started = await startAuthorisation();
      // Each at its own device: one device may start only three sign-ins in ten seconds.
      const attempt = async (way: 'badge' | 'code', pin: string, address = nextAddress()) =>
        signInFloor(
          {
            deviceCredential: (await newDevice()).credential,
            ...(way === 'badge'
              ? { badgeToken: worker.badgeToken }
              : { employeeCode: worker.employeeCode }),
            pin,
            oauth_query: started.oauthQuery,
          },
          address,
        );
      for (let guess = 0; guess < DEFAULT_THROTTLE_ATTEMPTS; guess += 1) {
        await expectGenericRefusal(await attempt(guess % 2 === 0 ? 'badge' : 'code', '00000000'));
      }
      // The right PIN now waits, by either way in; each from its own address, so both rows are kept.
      const [badgeAddress, codeAddress] = [nextAddress(), nextAddress()];
      await expectGenericRefusal(await attempt('badge', worker.pin, badgeAddress));
      await expectGenericRefusal(await attempt('code', worker.pin, codeAddress));
      for (const address of [badgeAddress, codeAddress]) {
        const rows = await db.select().from(signInAttempt).where(eq(signInAttempt.ip, address));
        expect(rows.map((row) => row.outcome)).toEqual(['throttled']);
      }
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 TC5 a disabled login with the right PIN gets 403 ACCESS_NOT_ACTIVE',
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      await db.update(login).set({ disabledAt: new Date() }).where(eq(login.userId, worker.userId));
      const started = await startAuthorisation();
      // By code: a disabled login's badge is not found at all, so that way answers the generic 401.
      const answer = await signInFloor({
        deviceCredential: device.credential,
        employeeCode: worker.employeeCode,
        pin: worker.pin,
        oauth_query: started.oauthQuery,
      });
      expect(answer.status).toBe(403);
      expect(errorAnswer.parse(await answer.json()).code).toBe('ACCESS_NOT_ACTIVE');
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 TC6 the answer is never stored by a cache, signed in or refused',
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      const started = await startAuthorisation();
      const body = {
        deviceCredential: device.credential,
        badgeToken: worker.badgeToken,
        oauth_query: started.oauthQuery,
      };
      const refused = await signInFloor({ ...body, pin: '00000000' });
      expect(refused.headers.get('cache-control')).toBe('no-store');
      const signedIn = await signInFloor({ ...body, pin: worker.pin });
      expect(signedIn.status).toBe(200);
      expect(signedIn.headers.get('cache-control')).toBe('no-store');
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it('IAM-F02 TC7 without a native client the endpoint answers 404', async () => {
    const webOnly = createAuth(db, loadEnv(settings));
    const device = await newDevice();
    const started = await startAuthorisation();
    const answer = await signInFloor(
      {
        deviceCredential: device.credential,
        employeeCode: 'FL-NOBODY',
        pin: '0000',
        oauth_query: started.oauthQuery,
      },
      nextAddress(),
      webOnly,
    );
    expect(answer.status).toBe(404);
  });

  it(
    'IAM-F02 TC8 the device credential sent to the token endpoint changes nothing',
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      const started = await startAuthorisation();
      const answer = await signInFloor({
        deviceCredential: device.credential,
        employeeCode: worker.employeeCode,
        pin: worker.pin,
        oauth_query: started.oauthQuery,
      });
      const code = await codeOf(answer, started.state);
      const seenBefore = (await readDevice(db, organizationId, device.id))?.lastSeenAt;
      const exchanged = await exchangeCode(code, started.verifier, {
        device_credential: device.credential,
        deviceCredential: device.credential,
      });
      expect(exchanged.status).toBe(200);
      const tokens = tokenAnswer.parse(await exchanged.json());
      expect((await sessionOfRefreshToken(tokens.refresh_token))?.deviceId).toBe(device.id);
      expect((await readDevice(db, organizationId, device.id))?.lastSeenAt).toEqual(seenBefore);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 a temporary PIN gets a change ticket and no session, and the person on the device stays signed in',
    async () => {
      const device = await newDevice();
      const onDevice = await newWorker();
      const newcomer = await newWorker();
      await signInWithBadge(device, onDevice);
      const { temporaryPin } = await issuePin(db, {
        organizationId,
        userId: newcomer.userId,
        issuedBy: 'supervisor-1',
      });
      const started = await startAuthorisation();
      const answer = await signInFloor({
        deviceCredential: device.credential,
        employeeCode: newcomer.employeeCode,
        pin: temporaryPin,
        oauth_query: started.oauthQuery,
      });
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({
        mustChangePin: true,
        changeTicket: expect.any(String),
      });
      const sessions = await db
        .select({ userId: session.userId })
        .from(session)
        .where(eq(session.deviceId, device.id));
      expect(sessions).toEqual([{ userId: onDevice.userId }]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 a body that names two people, or has no signed query, gets the generic 401 before any PIN check',
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      const started = await startAuthorisation();
      const costs = await hashCostsDuring(async () => {
        await expectGenericRefusal(
          await signInFloor({
            deviceCredential: device.credential,
            badgeToken: worker.badgeToken,
            employeeCode: worker.employeeCode,
            pin: worker.pin,
            oauth_query: started.oauthQuery,
          }),
        );
        await expectGenericRefusal(
          await signInFloor({
            deviceCredential: device.credential,
            employeeCode: worker.employeeCode,
            pin: worker.pin,
          }),
        );
        await expectGenericRefusal(await signInFloor({ pin: 42 }));
      });
      expect(costs).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  type Device = Awaited<ReturnType<typeof newDevice>>;
  type Worker = Awaited<ReturnType<typeof newWorker>>;

  /**
   * Signs the worker in by code while `between` changes the world after the PIN check and before
   * the session transaction, and expects the generic 401 with no session although the PIN was right.
   */
  async function expectRefusedAfterRightPin(
    between: (device: Device, worker: Worker) => Promise<unknown>,
  ): Promise<void> {
    const device = await newDevice();
    const worker = await newWorker();
    const started = await startAuthorisation();
    runBeforeSessionTransaction(() => between(device, worker));
    await expectGenericRefusal(
      await signInFloor({
        deviceCredential: device.credential,
        employeeCode: worker.employeeCode,
        pin: worker.pin,
        oauth_query: started.oauthQuery,
      }),
    );
    expect(await pinWasAccepted(device.id, worker.userId)).toBe(true);
    expect(await db.select().from(session).where(eq(session.userId, worker.userId))).toEqual([]);
  }

  it(
    'IAM-F02 a login disabled between the PIN check and the session gets the generic 401 and no session',
    () =>
      expectRefusedAfterRightPin((_device, worker) =>
        db.update(login).set({ disabledAt: new Date() }).where(eq(login.userId, worker.userId)),
      ),
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 a device revoked between the PIN check and the session gets the generic 401 and no session',
    () =>
      expectRefusedAfterRightPin((device) =>
        revokeDevice(db, {
          organizationId,
          id: device.id,
          expectedVersion: 1,
          revokedBy: 'supervisor-1',
        }),
      ),
    SCRYPT_TEST_TIMEOUT_MS,
  );

  /** A temporary PIN for the worker, and the change ticket its sign-in gets. */
  async function pinChangeTicketFor(
    device: { credential: string },
    worker: { userId: string; employeeCode: string },
  ) {
    const { temporaryPin } = await issuePin(db, {
      organizationId,
      userId: worker.userId,
      issuedBy: 'supervisor-1',
    });
    const started = await startAuthorisation();
    const answer = await signInFloor({
      deviceCredential: device.credential,
      employeeCode: worker.employeeCode,
      pin: temporaryPin,
      oauth_query: started.oauthQuery,
    });
    expect(answer.status).toBe(200);
    const { changeTicket } = z.object({ changeTicket: z.string() }).parse(await answer.json());
    return changeTicket;
  }

  it(
    'IAM-F02 a reissued PIN voids the change ticket of the earlier one',
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      const ticket = await pinChangeTicketFor(device, worker);
      expect(await readPinChangeTicket(db, organizationId, ticket)).toEqual({
        userId: worker.userId,
        deviceId: device.id,
        pinIssuedAt: expect.any(Date),
      });
      await issuePin(db, { organizationId, userId: worker.userId, issuedBy: 'supervisor-1' });
      expect(await readPinChangeTicket(db, organizationId, ticket)).toBeNull();
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F02 disabling the login removes its PIN change ticket',
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      const ticket = await pinChangeTicketFor(device, worker);
      expect(await readPinChangeTicket(db, organizationId, ticket)).not.toBeNull();
      await disableLogin({ auth, db }, worker.userId);
      expect(await readPinChangeTicket(db, organizationId, ticket)).toBeNull();
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    "IAM-F02 the web client's signed query gets the generic 401 and no PIN is checked",
    async () => {
      const device = await newDevice();
      const worker = await newWorker();
      const started = await startAuthorisation(webClient);
      const costs = await hashCostsDuring(async () => {
        await expectGenericRefusal(
          await signInFloor({
            deviceCredential: device.credential,
            badgeToken: worker.badgeToken,
            pin: worker.pin,
            oauth_query: started.oauthQuery,
          }),
        );
      });
      expect(costs).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    '#1226 TC3 wrong PINs at one device throttle that device, even for another person with the right PIN and from another address',
    async () => {
      // The device may fail four times the account limit.
      await setThrottleAttempts(1);
      const deviceLimit = 4;
      const device = await newDevice();
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      const worker = await newWorker();
      const started = await startAuthorisation();
      for (let guess = 0; guess < deviceLimit; guess += 1) {
        await expectGenericRefusal(
          await signInFloor({
            deviceCredential: device.credential,
            employeeCode: `FL-NOBODY-${guess}`,
            pin: '0000',
            oauth_query: started.oauthQuery,
          }),
        );
        // One device may start only three sign-ins in ten seconds.
        now += 10_000;
      }
      await expectGenericRefusal(
        await signInFloor({
          deviceCredential: device.credential,
          badgeToken: worker.badgeToken,
          pin: worker.pin,
          oauth_query: started.oauthQuery,
        }),
      );
      const rows = await db
        .select()
        .from(signInAttempt)
        .where(eq(signInAttempt.deviceId, device.id));
      expect(rows.filter((row) => row.outcome === 'throttled')).toHaveLength(1);
      expect(await db.select().from(session).where(eq(session.userId, worker.userId))).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );
});
