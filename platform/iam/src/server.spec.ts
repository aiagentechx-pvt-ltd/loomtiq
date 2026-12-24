import type { Server } from 'node:http';
import { connect } from 'node:net';
import { createAuth, type IamAuth } from './auth.js';
import { createDatabase } from './db.js';
import { loadEnv } from './env.js';
import { createHttpServer } from './server.js';

const env = loadEnv({
  NODE_ENV: 'test',
  IAM_API_AUDIENCE: 'http://localhost:3000',
  IAM_BASE_URL: 'http://127.0.0.1:4107',
  IAM_TRUSTED_ORIGINS: 'http://127.0.0.1:4107',
  IAM_WEB_CLIENT_ID: 'loomtiq-web',
  IAM_WEB_REDIRECT_URIS: 'http://127.0.0.1:4107/oidc-callback',
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: 'http://127.0.0.1:4107/signed-out',
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
  IAM_DB_CONNECTION_TIMEOUT_MS: '100',
  BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
  IAM_TRUSTED_PROXY_HOPS: '0',
});

describe('#1236 a request the service cannot handle', () => {
  // Out of reach: the library tries it once when it starts, and none of these requests needs it.
  const { pool, db } = createDatabase(env.IAM_DATABASE_URL, env.dbPool);
  let auth: IamAuth;
  let server: Server;

  beforeAll(async () => {
    auth = createAuth(db, env);
    // The library has tried the database, and logged that it failed, before a test reads the log.
    await auth.$context;
    server = createHttpServer(auth, db, {
      trustedProxyHops: 0,
      environment: null,
      secureCookies: false,
      secret: env.BETTER_AUTH_SECRET,
      displayName: env.IAM_DISPLAY_NAME,
      signInBrand: null,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  /** The whole answer to a request sent as written: an HTTP client would refuse to send a malformed one. */
  function answerTo(requestLine: string, headers: string[] = ['Host: a']): Promise<string> {
    const bound = server.address();
    if (typeof bound !== 'object' || bound === null) {
      throw new Error('The server is not listening.');
    }
    return new Promise((resolve, reject) => {
      const socket = connect(bound.port, '127.0.0.1');
      let answer = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => (answer += chunk));
      socket.on('error', reject);
      socket.on('close', () => resolve(answer));
      socket.write([requestLine, ...headers, 'Connection: close', '', ''].join('\r\n'));
    });
  }

  const statusOf = async (requestLine: string, headers?: string[]): Promise<string> =>
    (await answerTo(requestLine, headers)).split(' ')[1] ?? 'no answer';

  const health = () => statusOf('GET /health HTTP/1.1');

  it.each([
    ['a host that is no host', 'GET /api/auth/ok HTTP/1.1', ['Host: a b']],
    ['a whole address as its path', 'GET http://x/api/auth/ok HTTP/1.1', ['Host: a:4105']],
    ['a user name in its host', 'GET /api/auth/ok HTTP/1.1', ['Host: a@b']],
    [
      'a forwarded protocol that is none',
      'GET /api/auth/ok HTTP/1.1',
      ['Host: a', 'X-Forwarded-Proto: a b'],
    ],
    ['a method that cannot be passed on', 'TRACE /api/auth/ok HTTP/1.1', ['Host: a']],
    ['a path that is none', 'GET // HTTP/1.1', ['Host: a']],
  ])('#1236 TC1 with %s gets a 400, and the service runs on', async (_, requestLine, headers) => {
    expect(await statusOf(requestLine, headers)).toBe('400');
    expect(await health()).toBe('200');
  });

  it('#1236 TC2 an unexpected failure is a 500 that is logged without its message, and the service runs on', async () => {
    vi.spyOn(auth, 'handler').mockRejectedValueOnce(new RangeError('params: 4711'));
    const logged = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    expect(await statusOf('GET /api/auth/ok?token=secret HTTP/1.1')).toBe('500');

    expect(logged).toHaveBeenCalledExactlyOnceWith(
      '[iam] GET /api/auth/ok failed error=RangeError\n',
    );
    expect(await health()).toBe('200');
  });

  it('#1238 TC2 a route that answers 500 itself is logged with its method and path', async () => {
    vi.spyOn(auth, 'handler').mockResolvedValueOnce(new Response(null, { status: 500 }));
    const logged = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    expect(await statusOf('GET /api/auth/ok?token=secret HTTP/1.1')).toBe('500');

    expect(logged).toHaveBeenCalledExactlyOnceWith('[iam] GET /api/auth/ok answered 500\n');
  });

  it('#1236 TC3 a well-formed request is answered as before', async () => {
    const answer = await answerTo('GET /api/auth/ok HTTP/1.1');

    expect(answer).toContain('HTTP/1.1 200 OK');
    expect(answer.toLowerCase()).toContain('cache-control: no-store');
    expect(answer).toContain('{"ok":true}');
  });
});
