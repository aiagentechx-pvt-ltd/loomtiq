import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { CLIENT_ADDRESS_HEADER, PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice } from './floor-device.js';
import { openIntegrationDatabase } from './integration-database.js';
import { hashPassword } from './password-hash.js';
import { issuePin } from './pin.js';
import { login, member, organization, pinCredential, signInAttempt, user } from './schema.js';

// The library switches its rate limiter on only in production, and decides when it is imported.
vi.hoisted(() => {
  process.env.NODE_ENV = 'production';
});

const issuerOrigin = 'http://127.0.0.1:4106';
const audience = 'http://localhost:3000';
const fieldClientId = 'loomtiq-field';
const fieldRedirect = 'com.loomtiq.field:/oauth/callback';

const SHIFT = 30;
const PIN = '7391';
const NEW_PIN = '2580';
const PROVIDER_LIMIT = 200;
const DISCOVERY_LIMIT = 600;
const MINUTE_MS = 60_000;
const TOO_MANY = 429;

const env = loadEnv({
  NODE_ENV: 'test',
  IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
  BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
  IAM_TRUSTED_PROXY_HOPS: '0',
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_BASE_URL: issuerOrigin,
  IAM_TRUSTED_ORIGINS: issuerOrigin,
  IAM_API_AUDIENCE: audience,
  IAM_NATIVE_CLIENT_ID: fieldClientId,
  IAM_NATIVE_REDIRECT_URIS: fieldRedirect,
  IAM_WEB_CLIENT_ID: 'loomtiq-web',
  IAM_WEB_REDIRECT_URIS: `${issuerOrigin}/oidc-callback`,
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${issuerOrigin}/signed-out`,
});

const redirectAnswer = z.object({ url: z.string() });
const ticketAnswer = z.object({ changeTicket: z.string() });
const tokensAnswer = z.object({ refresh_token: z.string() });

interface FloorWorker {
  deviceCredential: string;
  employeeCode: string;
}

describe('a whole shift signs in behind one address (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;
  let pinHash: string;
  let addressesUsed = 0;
  /** The time the limits see. It stands still unless a test moves it. */
  let now: number;

  /** Its own client address for each test: the counts live as long as the process. */
  const nextAddress = (): string => {
    addressesUsed += 1;
    return `192.0.2.${addressesUsed}`;
  };

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    auth = createAuth(db, env);
    await ensureWebClient(auth, env);
    await ensureNativeClient(auth, env);
    pinHash = await hashPassword(PIN);
  });

  afterAll(() => close());

  beforeEach(async () => {
    organizationId = randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: `Shift end ${organizationId}`,
      slug: `shift-end-${organizationId}`,
      createdAt: new Date(),
    });
    now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  /** People with the PIN `PIN`, each with a device of their own. */
  async function newShift(howMany: number, pin: { mustChange: boolean }): Promise<FloorWorker[]> {
    const workers: FloorWorker[] = [];
    for (let made = 0; made < howMany; made += 1) {
      const userId = randomUUID();
      const employeeCode = `sh-${userId}`;
      await db.insert(user).values({ id: userId, name: 'Meena', email: `${userId}@x.invalid` });
      await db
        .insert(login)
        .values({ userId, organizationId, loginId: employeeCode, loginKey: employeeCode });
      await db.insert(member).values({ organizationId, userId, createdAt: new Date() });
      await issuePin(db, { organizationId, userId, issuedBy: 'supervisor-1' });
      await db
        .update(pinCredential)
        .set({ hash: pinHash, ...(pin.mustChange ? {} : { mustChange: false, expiresAt: null }) })
        .where(eq(pinCredential.userId, userId));
      const { credential } = await enrolDevice(db, {
        organizationId,
        branchId: randomUUID(),
        locationLabel: 'Gate 2',
        enrolledBy: 'supervisor-1',
      });
      workers.push({ deviceCredential: credential, employeeCode });
    }
    return workers;
  }

  /** A request as the HTTP server hands it over: both address headers name the caller. */
  const send = (path: string, address: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('origin', issuerOrigin);
    headers.set(PEER_HEADER, address);
    headers.set(CLIENT_ADDRESS_HEADER, address);
    return auth.handler(new Request(`${issuerOrigin}/api/auth${path}`, { ...init, headers }));
  };

  const sendForm = (path: string, address: string, form: Record<string, string>) =>
    send(path, address, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: fieldClientId, ...form }).toString(),
    });

  const sendJson = (path: string, address: string, body: Record<string, string>) =>
    send(path, address, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  /** The app reads the discovery document before each of its requests to the provider. */
  async function discover(address: string): Promise<void> {
    expect((await send('/.well-known/openid-configuration', address)).status).toBe(200);
  }

  async function startAuthorisation(address: string) {
    await discover(address);
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
      state: randomUUID(),
      client_id: fieldClientId,
      redirect_uri: fieldRedirect,
      response_type: 'code',
      scope: 'openid offline_access',
      resource: audience,
      prompt: 'login',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    const answer = await send(`/oauth2/authorize?${query.toString()}`, address);
    const signInPage =
      answer.headers.get('location') ?? redirectAnswer.parse(await answer.json()).url;
    return { oauthQuery: new URL(signInPage, issuerOrigin).search.slice(1), verifier };
  }

  const enterPin = (worker: FloorWorker, address: string, oauthQuery: string) =>
    sendJson('/sign-in/floor', address, { ...worker, pin: PIN, oauth_query: oauthQuery });

  /** The code exchange that ends a sign-in; the answer is the refresh token. */
  async function finishSignIn(answer: Response, verifier: string, address: string) {
    expect(answer.status).toBe(200);
    const redirect = new URL(redirectAnswer.parse(await answer.json()).url);
    await discover(address);
    const tokens = await sendForm('/oauth2/token', address, {
      grant_type: 'authorization_code',
      redirect_uri: fieldRedirect,
      resource: audience,
      code: redirect.searchParams.get('code') ?? '',
      code_verifier: verifier,
    });
    expect(tokens.status).toBe(200);
    return tokensAnswer.parse(await tokens.json()).refresh_token;
  }

  async function signIn(worker: FloorWorker, address: string): Promise<string> {
    const { oauthQuery, verifier } = await startAuthorisation(address);
    return finishSignIn(await enterPin(worker, address, oauthQuery), verifier, address);
  }

  async function changeTicketOf(worker: FloorWorker, address: string, oauthQuery: string) {
    const answer = await enterPin(worker, address, oauthQuery);
    expect(answer.status).toBe(200);
    return ticketAnswer.parse(await answer.json()).changeTicket;
  }

  it('#1220 TC1 thirty people behind one address sign in and out within 10 seconds', async () => {
    const address = nextAddress();
    const refreshTokens: string[] = [];
    for (const worker of await newShift(SHIFT, { mustChange: false })) {
      refreshTokens.push(await signIn(worker, address));
    }

    for (const token of refreshTokens) {
      await discover(address);
      expect((await sendForm('/oauth2/revoke', address, { token })).status).toBe(200);
    }
  });

  it('#1220 TC2 thirty people behind one address set their first PIN within 10 seconds', async () => {
    const address = nextAddress();
    for (const worker of await newShift(SHIFT, { mustChange: true })) {
      const { oauthQuery } = await startAuthorisation(address);
      const changeTicket = await changeTicketOf(worker, address, oauthQuery);
      const started = await startAuthorisation(address);
      const answer = await sendJson('/sign-in/floor/set-pin', address, {
        deviceCredential: worker.deviceCredential,
        changeTicket,
        newPin: NEW_PIN,
        oauth_query: started.oauthQuery,
      });
      await finishSignIn(answer, started.verifier, address);
    }
  });

  it('#1226 TC1 thirty people behind one address enter the right PIN at the same moment', async () => {
    const address = nextAddress();
    const { oauthQuery } = await startAuthorisation(address);

    const answers = await Promise.all(
      (await newShift(SHIFT, { mustChange: false })).map((worker) =>
        enterPin(worker, address, oauthQuery),
      ),
    );

    expect(answers.map((answer) => answer.status)).toEqual(
      Array.from({ length: SHIFT }, () => 200),
    );
  });

  it('#1226 TC6 thirty people behind one address set their first PIN at the same moment', async () => {
    const address = nextAddress();
    const { oauthQuery } = await startAuthorisation(address);
    const newcomers: { worker: FloorWorker; changeTicket: string }[] = [];
    for (const worker of await newShift(SHIFT, { mustChange: true })) {
      newcomers.push({
        worker,
        changeTicket: await changeTicketOf(worker, address, oauthQuery),
      });
    }

    const answers = await Promise.all(
      newcomers.map(({ worker, changeTicket }) =>
        sendJson('/sign-in/floor/set-pin', address, {
          deviceCredential: worker.deviceCredential,
          changeTicket,
          newPin: NEW_PIN,
          oauth_query: oauthQuery,
        }),
      ),
    );

    expect(answers.map((answer) => answer.status)).toEqual(
      Array.from({ length: SHIFT }, () => 200),
    );
  });

  it('#1220 TC2 a device may set three PINs in 10 seconds, and the fourth try is no failed attempt', async () => {
    const address = nextAddress();
    const [worker] = await newShift(1, { mustChange: true });
    const { oauthQuery } = await startAuthorisation(address);
    const setPin = () =>
      sendJson('/sign-in/floor/set-pin', address, {
        deviceCredential: worker?.deviceCredential ?? '',
        changeTicket: 'not-a-ticket',
        newPin: NEW_PIN,
        oauth_query: oauthQuery,
      });

    expect((await setPin()).status).toBe(401);
    expect((await setPin()).status).toBe(401);
    expect((await setPin()).status).toBe(401);
    const limited = await setPin();

    expect(limited.status).toBe(TOO_MANY);
    expect(limited.headers.get('retry-after')).toBe('10');
    const attempts = await db.select().from(signInAttempt).where(eq(signInAttempt.ip, address));
    expect(attempts).toHaveLength(3);
  });

  it('#1220 TC3 a session is refreshed while the shift signs in', async () => {
    const address = nextAddress();
    const [working, ...arriving] = await newShift(SHIFT, { mustChange: false });
    if (!working) {
      throw new Error('The shift is empty.');
    }
    const refreshToken = await signIn(working, address);
    for (const worker of arriving) {
      await signIn(worker, address);
    }

    const refreshed = await sendForm('/oauth2/token', address, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      resource: audience,
    });

    expect(refreshed.status).toBe(200);
  });

  const requests = {
    '/oauth2/token': (address: string) => sendForm('/oauth2/token', address, {}),
    '/oauth2/authorize': (address: string) => send('/oauth2/authorize', address),
    '/oauth2/revoke': (address: string) => sendForm('/oauth2/revoke', address, {}),
    '/.well-known/openid-configuration': (address: string) =>
      send('/.well-known/openid-configuration', address),
  };

  it.each([
    ['/oauth2/token', PROVIDER_LIMIT, '/oauth2/authorize'],
    ['/oauth2/authorize', PROVIDER_LIMIT, '/oauth2/revoke'],
    ['/oauth2/revoke', PROVIDER_LIMIT, '/oauth2/token'],
    ['/.well-known/openid-configuration', DISCOVERY_LIMIT, '/oauth2/token'],
  ] as const)(
    '#1220 TC4 a flood of %s is refused after %i, for its address and path only, until the minute ends',
    async (path, limit, otherPath) => {
      const address = nextAddress();
      const firstRequestAt = now;
      for (let sent = 0; sent < limit; sent += 1) {
        // Spread over the minute, so no pause ever ends the count.
        now = firstRequestAt + Math.floor((sent * MINUTE_MS) / limit);
        expect((await requests[path](address)).status).not.toBe(TOO_MANY);
      }

      const limited = await requests[path](address);
      expect(limited.status).toBe(TOO_MANY);
      expect(limited.headers.get('retry-after')).toBe('60');
      expect(limited.headers.get('cache-control')).toBe('no-store');
      expect((await requests[path](nextAddress())).status).not.toBe(TOO_MANY);
      expect((await requests[otherPath](address)).status).not.toBe(TOO_MANY);

      now = firstRequestAt + MINUTE_MS;
      expect((await requests[path](address)).status).not.toBe(TOO_MANY);
    },
  );

  it('#1220 TC5 the password sign-in still allows three in 10 seconds', async () => {
    const address = nextAddress();
    const statuses: number[] = [];
    for (let sent = 0; sent < 4; sent += 1) {
      statuses.push((await sendJson('/sign-in/employee-code', address, {})).status);
    }

    expect(statuses.map((status) => status === TOO_MANY)).toEqual([false, false, false, true]);
  });
});
