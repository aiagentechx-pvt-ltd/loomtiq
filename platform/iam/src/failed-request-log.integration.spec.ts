import type { Server } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createAuth } from './auth.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice } from './floor-device.js';
import { openIntegrationDatabase } from './integration-database.js';
import { organization } from './schema.js';
import { createHttpServer } from './server.js';

// The library checks the origin of a request only outside tests, and decides when it is imported.
vi.hoisted(() => {
  process.env.NODE_ENV = 'production';
  delete process.env.TEST;
});

const origin = 'http://127.0.0.1:4108';
const fieldRedirect = 'com.loomtiq.field:/oauth/callback';
const USER_AGENT = 'handheld-4711';
const ADDRESS = '127.0.0.1';

const env = loadEnv({
  NODE_ENV: 'test',
  IAM_API_AUDIENCE: 'http://localhost:3000',
  IAM_BASE_URL: origin,
  IAM_TRUSTED_ORIGINS: origin,
  IAM_WEB_CLIENT_ID: 'loomtiq-web',
  IAM_WEB_REDIRECT_URIS: `${origin}/oidc-callback`,
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${origin}/signed-out`,
  IAM_NATIVE_CLIENT_ID: 'loomtiq-field',
  IAM_NATIVE_REDIRECT_URIS: fieldRedirect,
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
  BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
  IAM_TRUSTED_PROXY_HOPS: '0',
});

const signInPageAnswer = z.object({ url: z.string() });

describe('#1238 the log of a failed request (integration)', () => {
  let db: IamDatabase;
  let close: () => Promise<void>;
  let server: Server;
  let base: string;
  let written: string[];

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    const auth = createAuth(db, env);
    await ensureWebClient(auth, env);
    await ensureNativeClient(auth, env);
    server = createHttpServer(auth, db, {
      trustedProxyHops: 0,
      environment: null,
      secureCookies: false,
      secret: env.BETTER_AUTH_SECRET,
      displayName: env.IAM_DISPLAY_NAME,
      signInBrand: null,
    });
    await new Promise<void>((resolve) => server.listen(0, ADDRESS, resolve));
    const bound = server.address();
    if (typeof bound !== 'object' || bound === null) {
      throw new Error('The server is not listening.');
    }
    base = `http://${ADDRESS}:${bound.port}/api/auth`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await close();
  });

  beforeEach(() => {
    written = [];
    const keep = (...parts: unknown[]) => {
      written.push(parts.map((part) => (part instanceof Error ? inspected(part) : part)).join(' '));
      return true;
    };
    vi.spyOn(process.stderr, 'write').mockImplementation(keep);
    vi.spyOn(process.stdout, 'write').mockImplementation(keep);
    for (const method of ['error', 'warn', 'info', 'log'] as const) {
      vi.spyOn(console, method).mockImplementation(keep);
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const inspected = (error: Error): string => `${error.message} ${error.stack}`;

  /** The attempt of a sign-in cannot be stored: the query of it reaches a database that is gone. */
  function loseDatabaseAtAttempt(): void {
    const pool = db.$client;
    const query = pool.query.bind(pool);
    vi.spyOn(pool, 'query').mockImplementation((...args: unknown[]) => {
      const [statement] = args;
      const text = JSON.stringify(statement);
      const isAttempt = text.includes('insert') && text.includes('sign_in_attempt');
      return isAttempt
        ? Promise.reject(Object.assign(new Error('gone'), { code: 'ECONNREFUSED' }))
        : Reflect.apply(query, pool, args);
    });
  }

  const post = (path: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}?trace=${randomUUID()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, 'user-agent': USER_AGENT, ...headers },
      body: JSON.stringify(body),
    });

  function expectOnlyKind(path: string, values: string[]): void {
    expect(written).toEqual([
      `[iam] POST /api/auth${path} failed error=DrizzleQueryError ECONNREFUSED\n`,
    ]);
    for (const value of [...values, ADDRESS, USER_AGENT]) {
      expect(written.join('')).not.toContain(value);
    }
  }

  it('#1238 TC1 a password sign-in that fails leaves its path and the kind of error, and no value', async () => {
    const employeeCode = `emp-${randomUUID()}`;
    loseDatabaseAtAttempt();

    const answer = await post('/sign-in/employee-code', { employeeCode, password: 'pass-4711' });

    expect(answer.status).toBe(500);
    expect(await answer.json()).toEqual({ error: 'server_error' });
    expectOnlyKind('/sign-in/employee-code', [employeeCode, 'pass-4711']);
  });

  it('#1238 TC1 a floor sign-in that fails leaves its path and the kind of error, and no value', async () => {
    const organizationId = randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: `Log ${organizationId}`,
      slug: `log-${organizationId}`,
      createdAt: new Date(),
    });
    const { credential } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: 'Gate 2',
      enrolledBy: 'admin-1',
    });
    const employeeCode = `emp-${randomUUID()}`;
    const oauthQuery = await startAuthorisation();
    loseDatabaseAtAttempt();

    const answer = await post('/sign-in/floor', {
      deviceCredential: credential,
      employeeCode,
      pin: '4711',
      oauth_query: oauthQuery,
    });

    expect(answer.status).toBe(500);
    expectOnlyKind('/sign-in/floor', [employeeCode, credential, '4711']);
  });

  it('#1238 TC3 a request from a foreign page is refused as before, and leaves only the origin of the page', async () => {
    const answer = await post(
      '/sign-out',
      {},
      { origin: '', referer: 'https://foreign.example/sign-in?sig=secret', cookie: 'a=b' },
    );

    expect(answer.status).toBe(403);
    expect(written.join('')).toContain('Invalid origin: https://foreign.example\n');
    expect(written.join('')).not.toContain('secret');
  });

  async function startAuthorisation(): Promise<string> {
    const query = new URLSearchParams({
      state: randomUUID(),
      client_id: 'loomtiq-field',
      redirect_uri: fieldRedirect,
      response_type: 'code',
      scope: 'openid offline_access',
      resource: env.IAM_API_AUDIENCE,
      prompt: 'login',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
    });
    const answer = await fetch(`${base}/oauth2/authorize?${query.toString()}`, {
      redirect: 'manual',
    });
    const signInPage =
      answer.headers.get('location') ?? signInPageAnswer.parse(await answer.json()).url;
    return new URL(signInPage, origin).search.slice(1);
  }
});
