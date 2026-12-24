import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, like } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { pinTicketIdentifier, readPinChangeTicket } from './floor-pin-ticket.js';
import { openIntegrationDatabase } from './integration-database.js';
import { disableLogin } from './login.js';
import { checkCredential, hashPassword, observeHashChecks } from './password-hash.js';
import { issuePin } from './pin.js';
import { savePolicyLevel } from './policy.js';
import {
  login,
  member,
  organization,
  pinCredential,
  session,
  signInAttempt,
  user,
  verification,
} from './schema.js';

const issuerOrigin = 'http://127.0.0.1:4104';
const apiAudience = 'http://localhost:3000';
const fieldClientId = 'loomtiq-field';
const fieldRedirect = 'com.loomtiq.field:/oauth/callback';
const webClient = { id: 'loomtiq-web', redirect: `${issuerOrigin}/oidc-callback` };
const SCRYPT_TEST_TIMEOUT_MS = 60_000;
/** A temporary PIN that is neither weak nor a run, so a test can sign in with it and then try to keep it. */
const TEMPORARY_PIN = '7391';
const NEW_PIN = '2580';
const MILLISECONDS_PER_MINUTE = 60_000;
/** What one address may send in a window, whatever it asks. */
const REQUESTS_PER_WINDOW = 100;
const WINDOW_MS = 10_000;

const fieldEnv = loadEnv({
  NODE_ENV: 'test',
  IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
  BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
  IAM_TRUSTED_PROXY_HOPS: '0',
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_BASE_URL: issuerOrigin,
  IAM_TRUSTED_ORIGINS: issuerOrigin,
  IAM_API_AUDIENCE: apiAudience,
  IAM_NATIVE_CLIENT_ID: fieldClientId,
  IAM_NATIVE_REDIRECT_URIS: fieldRedirect,
  IAM_WEB_CLIENT_ID: webClient.id,
  IAM_WEB_REDIRECT_URIS: webClient.redirect,
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${issuerOrigin}/signed-out`,
});

const redirectAnswer = z.object({ url: z.string() });
const ticketAnswer = z.object({ mustChangePin: z.literal(true), changeTicket: z.string() });
const errorAnswer = z.object({ code: z.string() });

/** Client addresses unique to this run: attempts outlive it in the shared database. */
const runOctet = 20 + Math.floor(Math.random() * 200);

describe('first PIN set at the floor (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;
  let addressesUsed = 0;

  /** Each request comes from its own address, so one test's attempts never slow another's. */
  const nextAddress = (): string => `10.${runOctet}.${(addressesUsed += 1)}.9`;

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    auth = createAuth(db, fieldEnv);
    await ensureNativeClient(auth, fieldEnv);
    await ensureWebClient(auth, fieldEnv);
  });

  beforeEach(async () => {
    organizationId = randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: `Floor PIN ${organizationId}`,
      slug: `floor-pin-${organizationId}`,
      createdAt: new Date(),
    });
  });

  // The cascade removes the organisation's logins, devices and PINs.
  afterEach(async () => {
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  afterAll(() => close());

  /** A person whose PIN is the temporary one, `TEMPORARY_PIN`. */
  async function newcomer() {
    const userId = randomUUID();
    const employeeCode = `FP-${userId.slice(0, 8)}`;
    await db.insert(user).values({ id: userId, name: 'Meena Rao', email: `${userId}@x.invalid` });
    await db.insert(login).values({
      userId,
      organizationId,
      loginId: employeeCode,
      loginKey: employeeCode.toLowerCase(),
    });
    await db.insert(member).values({ organizationId, userId, createdAt: new Date() });
    await issuePin(db, { organizationId, userId, issuedBy: 'supervisor-1' });
    await db
      .update(pinCredential)
      .set({ hash: await hashPassword(TEMPORARY_PIN) })
      .where(eq(pinCredential.userId, userId));
    return { userId, employeeCode };
  }

  async function newDevice() {
    const { device, credential } = await enrolDevice(db, {
      organizationId,
      enrolledBy: 'supervisor-1',
      locationLabel: 'Packing hall',
      branchId: randomUUID(),
    });
    return { id: device.id, credential };
  }

  /** The app's start of the authorisation request, with the signed query kept. */
  async function startAuthorisation(client = { id: fieldClientId, redirect: fieldRedirect }) {
    // The code is never exchanged here, so the challenge is any valid S256 value.
    const challenge = createHash('sha256').update(randomBytes(32)).digest('base64url');
    const authorize = new URL('/api/auth/oauth2/authorize', issuerOrigin);
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: client.id,
      redirect_uri: client.redirect,
      scope: 'openid offline_access',
      resource: apiAudience,
      state: randomUUID(),
      prompt: 'login',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();
    const answer = await auth.handler(new Request(authorize));
    const signInPage =
      answer.headers.get('location') ?? redirectAnswer.parse(await answer.json()).url;
    const oauthQuery = new URL(signInPage, issuerOrigin).search.slice(1);
    expect(new URLSearchParams(oauthQuery).get('sig')).toBeTruthy();
    return { oauthQuery };
  }

  const post = (path: string, body: Record<string, unknown>, address = nextAddress()) =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth/sign-in/${path}`, {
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

  /** The temporary PIN signs in: the answer holds the change ticket. */
  async function signInWithTemporaryPin(
    device: { credential: string },
    person: { employeeCode: string },
  ) {
    const started = await startAuthorisation();
    const answer = await post('floor', {
      deviceCredential: device.credential,
      employeeCode: person.employeeCode,
      pin: TEMPORARY_PIN,
      oauth_query: started.oauthQuery,
    });
    return { answer, started };
  }

  async function ticketFor(device: { credential: string }, person: { employeeCode: string }) {
    const { answer } = await signInWithTemporaryPin(device, person);
    expect(answer.status).toBe(200);
    return ticketAnswer.parse(await answer.json()).changeTicket;
  }

  async function setPin(device: { credential: string }, changeTicket: string, newPin: string) {
    const started = await startAuthorisation();
    return post('floor/set-pin', {
      deviceCredential: device.credential,
      changeTicket,
      newPin,
      oauth_query: started.oauthQuery,
    });
  }

  async function expectCode(answer: Response, status: number, code: string): Promise<void> {
    expect(answer.status).toBe(status);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(errorAnswer.parse(await answer.json()).code).toBe(code);
  }

  const storedPin = async (userId: string) => {
    const [row] = await db.select().from(pinCredential).where(eq(pinCredential.userId, userId));
    return row;
  };

  const sessionsOf = (userId: string) =>
    db.select().from(session).where(eq(session.userId, userId));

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

  afterEach(() => {
    observeHashChecks(null);
    vi.restoreAllMocks();
  });

  it(
    'IAM-F03 TC1 a temporary PIN starts no session and gives a ticket, and it works once',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const { answer } = await signInWithTemporaryPin(device, person);
      expect(answer.status).toBe(200);
      expect(answer.headers.get('cache-control')).toBe('no-store');
      const { changeTicket } = ticketAnswer.parse(await answer.json());
      expect(await readPinChangeTicket(db, organizationId, changeTicket)).toEqual({
        userId: person.userId,
        deviceId: device.id,
        pinIssuedAt: expect.any(Date),
      });
      expect(await sessionsOf(person.userId)).toEqual([]);
      const used = await storedPin(person.userId);
      expect(used?.mustChange).toBe(true);
      expect(used?.expiresAt && used.expiresAt.getTime() <= Date.now()).toBe(true);
      const again = await signInWithTemporaryPin(device, person);
      await expectCode(again.answer, 401, 'INVALID_LOGIN');
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC2 a PIN of the policy length is stored hashed, must_change clears and the session starts',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      const answer = await setPin(device, changeTicket, NEW_PIN);
      expect(answer.status).toBe(200);
      expect(answer.headers.get('cache-control')).toBe('no-store');
      expect(new URL(redirectAnswer.parse(await answer.json()).url).href).toContain(fieldRedirect);
      const stored = await storedPin(person.userId);
      expect(stored?.mustChange).toBe(false);
      expect(stored?.expiresAt).toBeNull();
      expect(stored?.hash.startsWith('scrypt$')).toBe(true);
      expect(Object.values(stored ?? {})).not.toContain(NEW_PIN);
      expect(
        await checkCredential({ stored: stored?.hash ?? null, password: NEW_PIN, skip: false }),
      ).toBe(true);
      expect(
        await checkCredential({
          stored: stored?.hash ?? null,
          password: TEMPORARY_PIN,
          skip: false,
        }),
      ).toBe(false);
      expect(await sessionsOf(person.userId)).toEqual([
        expect.objectContaining({ deviceId: device.id }),
      ]);
      const logins = await db
        .select()
        .from(signInAttempt)
        .where(and(eq(signInAttempt.userId, person.userId), eq(signInAttempt.outcome, 'success')));
      expect(logins.some((row) => row.deliveredAt === null)).toBe(true);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC2 the new PIN signs the person in at the next visit, with no ticket',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      await setPin(device, await ticketFor(device, person), NEW_PIN);
      const started = await startAuthorisation();
      const answer = await post('floor', {
        deviceCredential: device.credential,
        employeeCode: person.employeeCode,
        pin: NEW_PIN,
        oauth_query: started.oauthQuery,
      });
      expect(answer.status).toBe(200);
      expect(redirectAnswer.parse(await answer.json()).url).toContain(fieldRedirect);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC3 a PIN of the wrong length, the temporary one, one digit or a plain run is refused and the ticket stays valid',
    async () => {
      // Seven refusals in a row, more than the default `throttle.attempts` of 5: a refused new PIN is a typo, not a sign-in failure, so none is counted.
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      const refused = [
        ['123', 'PIN_WRONG_LENGTH'],
        ['25801', 'PIN_WRONG_LENGTH'],
        ['25a0', 'PIN_WRONG_LENGTH'],
        [TEMPORARY_PIN, 'PIN_SAME_AS_TEMPORARY'],
        ['1111', 'PIN_TOO_SIMPLE'],
        ['1234', 'PIN_TOO_SIMPLE'],
        ['4321', 'PIN_TOO_SIMPLE'],
      ] as const;
      // One device may set three PINs in 10 seconds, so each try comes 10 seconds after the last.
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      for (const [pin, code] of refused) {
        await expectCode(await setPin(device, changeTicket, pin), 400, code);
        now += WINDOW_MS;
      }
      expect(await readPinChangeTicket(db, organizationId, changeTicket)).not.toBeNull();
      expect((await storedPin(person.userId))?.mustChange).toBe(true);
      expect(await sessionsOf(person.userId)).toEqual([]);
      expect((await setPin(device, changeTicket, NEW_PIN)).status).toBe(200);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC4 an expired ticket is refused',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      await db
        .update(verification)
        .set({ expiresAt: new Date(Date.now() - MILLISECONDS_PER_MINUTE) })
        .where(eq(verification.identifier, pinTicketIdentifier(changeTicket)));
      await expectCode(await setPin(device, changeTicket, NEW_PIN), 401, 'CHANGE_EXPIRED');
      expect((await storedPin(person.userId))?.mustChange).toBe(true);
      expect(await sessionsOf(person.userId)).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC4 a ticket that was used is refused, and so are a made-up one and another device',
    async () => {
      const device = await newDevice();
      const otherDevice = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      await expectCode(await setPin(otherDevice, changeTicket, NEW_PIN), 401, 'CHANGE_EXPIRED');
      expect((await setPin(device, changeTicket, NEW_PIN)).status).toBe(200);
      await expectCode(await setPin(device, changeTicket, '9753'), 401, 'CHANGE_EXPIRED');
      await expectCode(await setPin(device, 'not-a-ticket', NEW_PIN), 401, 'CHANGE_EXPIRED');
      const stored = await storedPin(person.userId);
      expect(
        await checkCredential({ stored: stored?.hash ?? null, password: NEW_PIN, skip: false }),
      ).toBe(true);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    "IAM-F03 TC4 the web client's signed query and a missing device get the same refusal",
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      const web = await startAuthorisation(webClient);
      await expectCode(
        await post('floor/set-pin', {
          deviceCredential: device.credential,
          changeTicket,
          newPin: NEW_PIN,
          oauth_query: web.oauthQuery,
        }),
        401,
        'CHANGE_EXPIRED',
      );
      await expectCode(
        await setPin({ credential: 'no-such-device' }, changeTicket, NEW_PIN),
        401,
        'CHANGE_EXPIRED',
      );
      expect((await storedPin(person.userId))?.mustChange).toBe(true);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC5 a refused ticket counts as a sign-in failure and the next one from the device is throttled',
    async () => {
      await setThrottleAttempts(1);
      const device = await newDevice();
      await expectCode(await setPin(device, 'made-up-ticket', NEW_PIN), 401, 'CHANGE_EXPIRED');
      await expectCode(
        await setPin(device, 'another-made-up-ticket', NEW_PIN),
        401,
        'CHANGE_EXPIRED',
      );
      const rows = await db
        .select({ outcome: signInAttempt.outcome, category: signInAttempt.category })
        .from(signInAttempt)
        .where(eq(signInAttempt.deviceId, device.id));
      expect(rows).toContainEqual({ outcome: 'failure', category: 'temporary-expired' });
      expect(rows).toContainEqual({ outcome: 'throttled', category: 'throttled' });
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC5 an unknown device and a revoked one are recorded as unknown-device refusals under their customer',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      await revokeDevice(db, {
        organizationId,
        id: device.id,
        expectedVersion: 1,
        revokedBy: 'supervisor-1',
      });
      await expectCode(await setPin(device, changeTicket, NEW_PIN), 401, 'CHANGE_EXPIRED');
      const revoked = await db
        .select({ category: signInAttempt.category, organizationId: signInAttempt.organizationId })
        .from(signInAttempt)
        .where(eq(signInAttempt.deviceId, device.id));
      expect(revoked).toContainEqual({ category: 'unknown-device', organizationId });
      await expectCode(
        await setPin({ credential: randomBytes(24).toString('base64url') }, changeTicket, NEW_PIN),
        401,
        'CHANGE_EXPIRED',
      );
      expect((await storedPin(person.userId))?.mustChange).toBe(true);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 a login disabled through disableLogin loses its ticket, so the set is refused as expired and the PIN is not changed',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      await disableLogin({ auth, db }, person.userId);
      const before = await storedPin(person.userId);
      await expectCode(await setPin(device, changeTicket, NEW_PIN), 401, 'CHANGE_EXPIRED');
      expect(await storedPin(person.userId)).toEqual(before);
      expect(await sessionsOf(person.userId)).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 a login disabled without losing its ticket gets 403 ACCESS_NOT_ACTIVE and the PIN is not changed',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      await db.update(login).set({ disabledAt: new Date() }).where(eq(login.userId, person.userId));
      const before = await storedPin(person.userId);
      await expectCode(await setPin(device, changeTicket, NEW_PIN), 403, 'ACCESS_NOT_ACTIVE');
      expect(await storedPin(person.userId)).toEqual(before);
      expect(await sessionsOf(person.userId)).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  /** Runs `between` once, inside the ticket's transaction seam: after the PIN check, before the PIN is used up. */
  function runBeforeTicketTransaction(between: () => Promise<unknown>): void {
    const original = db.transaction.bind(db);
    vi.spyOn(db, 'transaction').mockImplementationOnce(async (run, config) => {
      await between();
      return original(run, config);
    });
  }

  const ticketRowsOf = (userId: string) =>
    db
      .select()
      .from(verification)
      .where(like(verification.value, `${userId}:%`));

  it(
    'IAM-F03 TC1 a temporary PIN reissued between the check and the ticket gives no ticket and the new PIN is untouched',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      let reissued: Awaited<ReturnType<typeof storedPin>>;
      runBeforeTicketTransaction(async () => {
        await issuePin(db, { organizationId, userId: person.userId, issuedBy: 'supervisor-2' });
        reissued = await storedPin(person.userId);
      });
      const { answer } = await signInWithTemporaryPin(device, person);
      await expectCode(answer, 401, 'INVALID_LOGIN');
      expect(await storedPin(person.userId)).toEqual(reissued);
      expect(await ticketRowsOf(person.userId)).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC1 a temporary PIN used by another sign-in between the check and the ticket gives exactly one ticket',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      let other: Awaited<ReturnType<typeof signInWithTemporaryPin>> | undefined;
      runBeforeTicketTransaction(async () => {
        other = await signInWithTemporaryPin(device, person);
      });
      const { answer } = await signInWithTemporaryPin(device, person);
      await expectCode(answer, 401, 'INVALID_LOGIN');
      expect(other?.answer.status).toBe(200);
      expect(await ticketRowsOf(person.userId)).toHaveLength(1);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC5 a throttled set with a valid ticket does no hashing and the PIN is not changed',
    async () => {
      await setThrottleAttempts(1);
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      const started = await startAuthorisation();
      await expectCode(
        await post('floor', {
          deviceCredential: device.credential,
          employeeCode: person.employeeCode,
          pin: '0000',
          oauth_query: started.oauthQuery,
        }),
        401,
        'INVALID_LOGIN',
      );
      const costs: number[] = [];
      observeHashChecks((cost) => costs.push(cost));
      await expectCode(await setPin(device, changeTicket, NEW_PIN), 401, 'CHANGE_EXPIRED');
      expect(costs).toEqual([]);
      expect((await storedPin(person.userId))?.mustChange).toBe(true);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    '#1226 TC6 a device that failed too often sets no PIN, whatever its address',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      // Four times the five attempts of the default policy.
      const deviceLimit = 20;
      await db.insert(signInAttempt).values(
        Array.from({ length: deviceLimit }, () => ({
          organizationId,
          accountKey: randomUUID(),
          ip: nextAddress(),
          deviceId: device.id,
          outcome: 'failure',
          category: 'wrong-pin',
          occurredAt: new Date(),
        })),
      );

      await expectCode(await setPin(device, changeTicket, NEW_PIN), 401, 'CHANGE_EXPIRED');
      expect((await storedPin(person.userId))?.mustChange).toBe(true);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC3 the temporary PIN as the new PIN is a counted failure of its own category, and a weak PIN is not',
    async () => {
      const device = await newDevice();
      const person = await newcomer();
      const changeTicket = await ticketFor(device, person);
      await expectCode(
        await setPin(device, changeTicket, TEMPORARY_PIN),
        400,
        'PIN_SAME_AS_TEMPORARY',
      );
      await expectCode(await setPin(device, changeTicket, '1234'), 400, 'PIN_TOO_SIMPLE');
      const rows = await db
        .select({ outcome: signInAttempt.outcome, category: signInAttempt.category })
        .from(signInAttempt)
        .where(and(eq(signInAttempt.deviceId, device.id), eq(signInAttempt.userId, person.userId)));
      expect(rows).toContainEqual({ outcome: 'failure', category: 'same-as-temporary-pin' });
      expect(rows.filter((row) => row.category === 'wrong-pin')).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F03 TC5 one address that asks too often gets a 429 before any database work',
    async () => {
      const address = nextAddress();
      const sendUnsigned = () =>
        post(
          'floor/set-pin',
          { deviceCredential: 'x', changeTicket: 'y', newPin: NEW_PIN },
          address,
        );
      for (let request = 0; request < REQUESTS_PER_WINDOW; request += 1) {
        expect((await sendUnsigned()).status).toBe(401);
      }
      const selects = vi.spyOn(db, 'select');
      const limited = await sendUnsigned();
      expect(limited.status).toBe(429);
      expect(limited.headers.get('retry-after')).toBe('10');
      expect(limited.headers.get('cache-control')).toBe('no-store');
      expect(selects).not.toHaveBeenCalled();
      selects.mockRestore();
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );
});
