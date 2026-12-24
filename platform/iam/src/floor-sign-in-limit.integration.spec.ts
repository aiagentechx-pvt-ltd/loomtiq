import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { request as httpRequest, type Server } from 'node:http';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { openIntegrationDatabase } from './integration-database.js';
import { savePolicyLevel } from './policy.js';
import { organization, signInAttempt } from './schema.js';
import { createHttpServer } from './server.js';

// The library switches its rate limiter on only in production, and decides when it is imported.
vi.hoisted(() => {
  process.env.NODE_ENV = 'production';
});

const issuerOrigin = 'http://127.0.0.1:4105';
const fieldClientId = 'loomtiq-field';
const fieldRedirect = 'com.loomtiq.field:/oauth/callback';
const secret = 'local-only-iam-secret-change-me-now';

const SIGN_INS_PER_DEVICE = 3;
const DEFAULT_PER_ADDRESS = 30;
const HIGHEST_PER_ADDRESS = 100;
/** The library's own limit on the sign-in routes, per address in 10 seconds. */
const LIBRARY_LIMIT = 3;
const TOO_MANY = 429;

const envBehind = (proxies: number) =>
  loadEnv({
    NODE_ENV: 'test',
    IAM_API_AUDIENCE: 'http://localhost:3000',
    IAM_BASE_URL: issuerOrigin,
    IAM_TRUSTED_ORIGINS: issuerOrigin,
    IAM_WEB_CLIENT_ID: 'loomtiq-web',
    IAM_WEB_REDIRECT_URIS: `${issuerOrigin}/oidc-callback`,
    IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${issuerOrigin}/signed-out`,
    IAM_NATIVE_CLIENT_ID: fieldClientId,
    IAM_NATIVE_REDIRECT_URIS: fieldRedirect,
    IAM_DISPLAY_NAME: 'loomtiq',
    IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
    BETTER_AUTH_SECRET: secret,
    IAM_TRUSTED_PROXY_HOPS: String(proxies),
  });

const signInPageAnswer = z.object({ url: z.string() });
const errorAnswer = z.object({ code: z.string() });

describe('how many floor sign-ins may start (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let oauthQuery: string;
  let organizationIds: string[];
  let addressesUsed = 0;

  /** Its own client address for each test: the counts live as long as the process. */
  const nextAddress = (): string => {
    addressesUsed += 1;
    return `203.0.113.${addressesUsed}`;
  };

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    auth = createAuth(db, envBehind(0));
    await ensureWebClient(auth, envBehind(0));
    await ensureNativeClient(auth, envBehind(0));
    oauthQuery = await startAuthorisation();
  });

  afterAll(() => close());

  beforeEach(() => {
    organizationIds = [];
  });

  afterEach(async () => {
    for (const id of organizationIds) {
      await db.delete(organization).where(eq(organization.id, id));
    }
  });

  /** The signed query of an authorisation request, which any number of these sign-ins may name. */
  async function startAuthorisation(): Promise<string> {
    const query = new URLSearchParams({
      state: randomUUID(),
      client_id: fieldClientId,
      redirect_uri: fieldRedirect,
      response_type: 'code',
      scope: 'openid offline_access',
      resource: 'http://localhost:3000',
      prompt: 'login',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
    });
    const answer = await auth.handler(
      new Request(`${issuerOrigin}/api/auth/oauth2/authorize?${query.toString()}`),
    );
    const signInPage =
      answer.headers.get('location') ?? signInPageAnswer.parse(await answer.json()).url;
    return new URL(signInPage, issuerOrigin).search.slice(1);
  }

  async function newCustomer(signInsPerAddress?: number): Promise<string> {
    const id = randomUUID();
    organizationIds.push(id);
    await db.insert(organization).values({
      id,
      name: `Shift ${id}`,
      slug: `shift-${id}`,
      createdAt: new Date(),
    });
    if (signInsPerAddress !== undefined) {
      await savePolicyLevel(db, {
        organizationId: id,
        application: null,
        patch: { 'floor.signInsPerAddress': signInsPerAddress },
        expectedVersion: 0,
        updatedBy: 'admin-1',
      });
    }
    return id;
  }

  const newDevice = (organizationId: string) =>
    enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: 'Gate 2',
      enrolledBy: 'admin-1',
    });

  async function newDevices(organizationId: string, howMany: number): Promise<string[]> {
    const credentials: string[] = [];
    for (let made = 0; made < howMany; made += 1) {
      credentials.push((await newDevice(organizationId)).credential);
    }
    return credentials;
  }

  /** A sign-in with a tile that is not on the device's list: refused with a 401 and no PIN check. */
  const floorBody = (deviceCredential: string, query = oauthQuery) => ({
    deviceCredential,
    userId: randomUUID(),
    pin: '0000',
    oauth_query: query,
  });

  const signIn = (deviceCredential: string, address: string, query = oauthQuery) =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth/sign-in/floor`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: issuerOrigin,
          [PEER_HEADER]: address,
        },
        body: JSON.stringify(floorBody(deviceCredential, query)),
      }),
    );

  /** The status of one sign-in after the other. */
  async function statusesOf(credentials: string[], address: string): Promise<number[]> {
    const statuses: number[] = [];
    for (const credential of credentials) {
      statuses.push((await signIn(credential, address)).status);
    }
    return statuses;
  }

  const refusedAsWrong = (howMany: number) => Array.from({ length: howMany }, () => 401);
  const times = (credential: string, howMany: number) =>
    Array.from({ length: howMany }, () => credential);

  it('#647 TC9 a device may start three sign-ins, whatever its address, and another device is not slowed', async () => {
    const [busy = '', quiet = ''] = await newDevices(await newCustomer(), 2);

    expect(await statusesOf(times(busy, SIGN_INS_PER_DEVICE), nextAddress())).toEqual(
      refusedAsWrong(SIGN_INS_PER_DEVICE),
    );

    const address = nextAddress();
    expect(await statusesOf([busy, quiet], address)).toEqual([TOO_MANY, 401]);
  });

  it('#647 TC10 thirty devices behind one address may start a sign-in, and the next one waits', async () => {
    const devices = await newDevices(await newCustomer(), DEFAULT_PER_ADDRESS + 1);

    expect(await statusesOf(devices, nextAddress())).toEqual([
      ...refusedAsWrong(DEFAULT_PER_ADDRESS),
      TOO_MANY,
    ]);
  });

  it('#647 TC10 the number for an address is the policy of the customer, and each customer has its own count', async () => {
    const signInsPerAddress = 4;
    const strict = await newDevices(await newCustomer(signInsPerAddress), signInsPerAddress + 1);
    const [other = ''] = await newDevices(await newCustomer(), 1);
    const address = nextAddress();

    expect(await statusesOf([...strict, other], address)).toEqual([
      ...refusedAsWrong(signInsPerAddress),
      TOO_MANY,
      401,
    ]);
  });

  it('#647 TC10 a device that repeats itself uses up nothing of its address', async () => {
    const signInsPerAddress = 4;
    const [stuck = '', healthy = ''] = await newDevices(await newCustomer(signInsPerAddress), 2);
    const address = nextAddress();

    await statusesOf(times(stuck, 10), address);

    expect(await statusesOf([healthy], address)).toEqual([401]);
  });

  it('#647 TC11 unknown and revoked devices share three sign-ins for their address, and slow no enrolled device', async () => {
    const organizationId = await newCustomer();
    const revoked = await newDevice(organizationId);
    await revokeDevice(db, {
      organizationId,
      id: revoked.device.id,
      revokedBy: 'admin-1',
      expectedVersion: revoked.device.version,
    });
    const [enrolled = ''] = await newDevices(organizationId, 1);
    const address = nextAddress();

    const statuses = await statusesOf(
      ['unknown-1', revoked.credential, 'unknown-2', 'unknown-3', revoked.credential, enrolled],
      address,
    );

    expect(statuses).toEqual([401, 401, 401, TOO_MANY, TOO_MANY, 401]);
  });

  it('#647 TC12 a sign-in past the limit says when to try again and is no failed attempt', async () => {
    const [device = ''] = await newDevices(await newCustomer(), 1);
    const address = nextAddress();
    await statusesOf(times(device, SIGN_INS_PER_DEVICE), address);

    const limited = await signIn(device, address);

    expect(limited.status).toBe(TOO_MANY);
    expect(limited.headers.get('retry-after')).toBe('10');
    expect(limited.headers.get('cache-control')).toBe('no-store');
    expect(errorAnswer.parse(await limited.json()).code).toBe('RATE_LIMITED');
    const attempts = await db.select().from(signInAttempt).where(eq(signInAttempt.ip, address));
    expect(attempts).toHaveLength(SIGN_INS_PER_DEVICE);
  });

  it('#647 TC12 requests that never reach the sign-in are limited too', async () => {
    const address = nextAddress();
    for (let sent = 0; sent < HIGHEST_PER_ADDRESS; sent += 1) {
      expect((await signIn('unknown', address, 'sig=forged')).status).toBe(400);
    }

    const limited = await signIn('unknown', address, 'sig=forged');

    expect(limited.status).toBe(TOO_MANY);
    expect(limited.headers.get('retry-after')).toBe('10');
    expect(limited.headers.get('cache-control')).toBe('no-store');
  });

  describe('the address of the caller, over HTTP', () => {
    let server: Server;

    async function listenBehind(proxies: number): Promise<void> {
      const env = envBehind(proxies);
      server = createHttpServer(createAuth(db, env), db, {
        trustedProxyHops: proxies,
        environment: null,
        secureCookies: false,
        secret,
        displayName: 'loomtiq',
        signInBrand: env.IAM_SIGN_IN_BRAND,
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    }

    afterEach(() => new Promise((resolve) => server.close(resolve)));

    function statusOf(
      path: string,
      headers: Record<string, string>,
      body: Record<string, unknown>,
    ): Promise<number | undefined> {
      const bound = server.address();
      if (typeof bound !== 'object' || bound === null) {
        throw new Error('The server is not listening.');
      }
      return new Promise((resolve, reject) => {
        const sent = httpRequest(
          {
            host: '127.0.0.1',
            port: bound.port,
            method: 'POST',
            path: `/api/auth${path}`,
            headers: { 'content-type': 'application/json', origin: issuerOrigin, ...headers },
          },
          (answer) => {
            answer.resume();
            answer.on('end', () => resolve(answer.statusCode));
          },
        );
        sent.on('error', reject);
        sent.end(JSON.stringify(body));
      });
    }

    /** A password sign-in, one of the routes that keep the library's limit. */
    const passwordSignIn = (headers: Record<string, string>) =>
      statusOf('/sign-in/employee-code', headers, {});

    /** Whether a caller is refused after others have used up the limit. */
    async function isLimitedAfter(
      earlier: (request: number) => Record<string, string>,
      caller: Record<string, string>,
    ): Promise<boolean> {
      for (let request = 0; request < LIBRARY_LIMIT; request += 1) {
        expect(await passwordSignIn(earlier(request))).not.toBe(TOO_MANY);
      }
      return (await passwordSignIn(caller)) === TOO_MANY;
    }

    it.each([
      ['one proxy', 1, ''],
      ['two proxies', 2, ', 198.51.100.250'],
    ])(
      '#647 TC13 behind %s each caller has a count of its own',
      async (_name, proxies, addedByTheNextProxy) => {
        await listenBehind(proxies);
        const from = (address: string) => ({
          'x-forwarded-for': `${address}${addedByTheNextProxy}`,
        });
        const [first, second] = [nextAddress(), nextAddress()];

        expect(await isLimitedAfter(() => from(first), from(second))).toBe(false);
        expect(await passwordSignIn(from(first))).toBe(TOO_MANY);
      },
    );

    it('#647 TC13 behind two proxies the floor sign-in counts the caller too, whatever it writes itself', async () => {
      await listenBehind(2);
      const signInsPerAddress = 3;
      const devices = await newDevices(await newCustomer(signInsPerAddress), 5);
      const [site, otherSite] = [nextAddress(), nextAddress()];
      const statuses: (number | undefined)[] = [];
      for (const [index, credential] of devices.entries()) {
        const address = index === devices.length - 1 ? otherSite : site;
        statuses.push(
          await statusOf(
            '/sign-in/floor',
            { 'x-forwarded-for': `192.0.2.${index}, ${address}, 198.51.100.250` },
            floorBody(credential),
          ),
        );
      }

      expect(statuses).toEqual([...refusedAsWrong(signInsPerAddress), TOO_MANY, 401]);
    });

    it('#647 TC13 behind two proxies a flood is refused for the address it comes from', async () => {
      await listenBehind(2);
      const [flooding, quiet] = [nextAddress(), nextAddress()];
      const forgedRequest = (address: string) =>
        statusOf(
          '/sign-in/floor',
          { 'x-forwarded-for': `${address}, 198.51.100.250` },
          floorBody('unknown', 'sig=forged'),
        );
      for (let sent = 0; sent < HIGHEST_PER_ADDRESS; sent += 1) {
        expect(await forgedRequest(flooding)).toBe(400);
      }

      expect(await forgedRequest(flooding)).toBe(TOO_MANY);
      expect(await forgedRequest(quiet)).toBe(400);
    });

    it('#647 TC13 a caller cannot get a new count with addresses it writes itself', async () => {
      await listenBehind(1);
      const address = nextAddress();
      const forged = (request: number) => ({
        'x-forwarded-for': `192.0.2.${request}, ${address}`,
        'x-iam-client-address': `192.0.2.${request}`,
      });

      expect(await isLimitedAfter(forged, forged(9))).toBe(true);
    });

    it('#647 TC13 with no proxy the header is not read', async () => {
      await listenBehind(0);
      const forged = (request: number) => ({ 'x-forwarded-for': `192.0.2.${request}` });

      expect(await isLimitedAfter(forged, forged(9))).toBe(true);
    });

    it('#647 TC13 an IPv6 caller is counted by its /64', async () => {
      await listenBehind(1);
      const from = (address: string) => ({ 'x-forwarded-for': address });

      expect(
        await isLimitedAfter(
          (request) => from(`2001:db8:1:1::${request}`),
          from('2001:db8:1:2::1'),
        ),
      ).toBe(false);
      expect(await passwordSignIn(from('2001:db8:1:1:ffff::9'))).toBe(TOO_MANY);
    });
  });
});
