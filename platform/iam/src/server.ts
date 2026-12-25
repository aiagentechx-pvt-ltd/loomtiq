import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { toNodeHandler } from 'better-auth/node';
import type { IamAuth } from './auth.js';
import { CLIENT_ADDRESS_HEADER, libraryClientAddress, PEER_HEADER } from './client-address.js';
import type { IamEnv, SignInBrand } from './env.js';
import { errorKind } from './error-kind.js';
import { findOrganizationIdByHost } from './host.js';
import { currentNotices } from './notice.js';
import { resolvePolicy } from './policy.js';
import {
  CLIENT_LIMIT_WINDOW_SECONDS,
  createClientLimit,
  createSignInInfoHandler,
  PAGE_LOADS_PER_WINDOW,
  WEB_APPLICATION,
} from './public-sign-in.js';
import {
  clearedRememberedCookie,
  decodeRemembered,
  readCookieValue,
  REMEMBERED_COOKIE,
} from './remembered-employee.js';
import { createDatabase, type IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import type { Iam } from './login.js';
import { migrateIam } from './migrate.js';
import { seedDevIdentity } from './seed.js';
import { renderSignInPage } from './sign-in-page.js';
import { renderRefusedPage } from './sign-in-refused-page.js';
import { createAuth } from './auth.js';

export type HttpServerOptions = {
  /** Reverse proxies in front of IAM (`IAM_TRUSTED_PROXY_HOPS`). */
  trustedProxyHops: number;
  /** The footer label outside production, or null. */
  environment: string | null;
  /** True when IAM is served over https. */
  secureCookies: boolean;
  /** `BETTER_AUTH_SECRET`: signs the remembered-employee cookie. */
  secret: string;
  /** `IAM_DISPLAY_NAME`: product name on the sign-in page. */
  displayName: string;
  /** `IAM_SIGN_IN_BRAND`: optional brand-panel copy, or null. */
  signInBrand: SignInBrand | null;
};

export function createHttpServer(
  auth: IamAuth,
  db: IamDatabase,
  options: HttpServerOptions,
): Server {
  const signInInfo = createSignInInfoHandler({
    db,
    trustedProxyHops: options.trustedProxyHops,
    environment: options.environment,
  });
  const refusePageLoad = createPageRefusal(options);
  const isPageWithinLimit = createClientLimit(options.trustedProxyHops, PAGE_LOADS_PER_WINDOW);
  return createServer((req, res) => {
    const url = URL.parse(req.url ?? '/', 'http://127.0.0.1');
    if (!url) {
      sendError(res, 400, 'bad_request');
      return;
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/sign-in') {
      if (!isPageWithinLimit(req)) {
        refusePageLoad(res);
        return;
      }
      void sendSignIn(db, req.headers.host, req.headers.cookie, options, res);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/public/sign-in-info') {
      void signInInfo(req, res);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/public/sign-in/forget-employee') {
      // "Not you?": the cookie is HttpOnly, so only the server can clear it. It says nothing about any code.
      res.writeHead(204, {
        'cache-control': 'no-store',
        'set-cookie': clearedRememberedCookie(options.secureCookies),
      });
      res.end();
      return;
    }
    if (url.pathname === '/api/auth' || url.pathname.startsWith('/api/auth/')) {
      // These responses can carry a session token, a change ticket or OAuth tokens.
      res.setHeader('cache-control', 'no-store');
      // The socket's address is the only one the client cannot choose. Whatever it sent under this name is replaced.
      req.headers[PEER_HEADER] = req.socket.remoteAddress ?? '';
      const forwardedFor = req.headers['x-forwarded-for'];
      req.headers[CLIENT_ADDRESS_HEADER] = libraryClientAddress({
        forwardedFor: Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor,
        peer: req.socket.remoteAddress,
        hops: options.trustedProxyHops,
      });
      void answerAuthRequest(auth, req, res);
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });
}

/**
 * Hands a request to Better Auth. The library makes a web request of it first, which fails for a
 * malformed host, address or method: that is a 400. Every failure is answered here, because one
 * that nothing catches ends the process, and with it the service for everyone.
 */
async function answerAuthRequest(
  auth: IamAuth,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  let isWellFormed = false;
  const handle = toNodeHandler(async (request: Request) => {
    isWellFormed = true;
    const answer = await auth.handler(request);
    if (answer.status === 500) {
      // The route answered its own error, so its kind is not known here (platform/iam/AGENTS.md, Failed requests).
      logFailure(req, 'answered 500');
    }
    return answer;
  });
  try {
    await handle(req, res);
  } catch (error) {
    if (!isWellFormed) {
      sendError(res, 400, 'bad_request');
      return;
    }
    logFailure(req, `failed error=${errorKind(error)}`);
    sendError(res, 500, 'server_error');
  }
}

/** The path without its query, which can hold a code or a token. */
function logFailure(req: IncomingMessage, outcome: string): void {
  const [path] = (req.url ?? '').split('?');
  process.stderr.write(`[iam] ${req.method} ${path} ${outcome}\n`);
}

/** Ends the answer with an error, or cuts it off when part of it has been sent. */
function sendError(res: ServerResponse, status: number, error: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify({ error }));
}

/** Makes the answer to a page load past the limit. The page is built once, so that a refusal costs next to nothing. */
function createPageRefusal(
  options: Pick<HttpServerOptions, 'displayName' | 'signInBrand'>,
): (res: ServerResponse) => void {
  const page = renderRefusedPage({ product: options.displayName, brand: options.signInBrand });
  return (res) => {
    res.writeHead(429, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'retry-after': String(CLIENT_LIMIT_WINDOW_SECONDS),
    });
    res.end(page);
  };
}

/** The sign-in page belongs to a customer. An unknown host gets the same not-found as an unknown path. */
async function sendSignIn(
  db: IamDatabase,
  host: string | undefined,
  cookie: string | undefined,
  options: Pick<HttpServerOptions, 'secret' | 'displayName' | 'signInBrand' | 'environment'>,
  res: ServerResponse,
): Promise<void> {
  try {
    const organizationId = await findOrganizationIdByHost(db, host);
    if (organizationId === null) {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'not_found' }));
      return;
    }
    // One after the other: anyone can load this page, so a load holds one pool connection, not two.
    const { values } = await resolvePolicy(db, organizationId, null);
    const notices = await currentNotices(db, organizationId, WEB_APPLICATION);
    // A customer that does not allow remembering never has a person shown, whatever the cookie holds.
    const remembered = values.rememberEmployeeAllowed
      ? decodeRemembered(readCookieValue(cookie, REMEMBERED_COOKIE), options.secret)
      : null;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(
      renderSignInPage({
        product: options.displayName,
        brand: options.signInBrand,
        notices: notices.map((notice) => notice.text),
        environment: options.environment,
        minPasswordLength: values.password.minLength,
        remembered,
        keepSignedInAllowed: values.keepSignedInAllowed,
      }),
    );
  } catch {
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'server_error' }));
  }
}

export type RunningIam = {
  auth: IamAuth;
  db: IamDatabase;
  env: IamEnv;
  port: number;
  close: () => Promise<void>;
};

export async function startIam(env: IamEnv): Promise<RunningIam> {
  const { pool, db } = createDatabase(env.IAM_DATABASE_URL, env.dbPool);
  try {
    await migrateIam(db);
    const auth = createAuth(db, env);
    await ensureWebClient(auth, env);
    await ensureNativeClient(auth, env);
    await seedDevIdentity({ auth, db } satisfies Iam, env);
    const server = createHttpServer(auth, db, {
      trustedProxyHops: env.IAM_TRUSTED_PROXY_HOPS,
      environment: env.IAM_ENVIRONMENT_LABEL,
      secureCookies: env.IAM_BASE_URL.startsWith('https:'),
      secret: env.BETTER_AUTH_SECRET,
      displayName: env.IAM_DISPLAY_NAME,
      signInBrand: env.IAM_SIGN_IN_BRAND,
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(env.IAM_PORT, '0.0.0.0', () => {
        server.off('error', reject);
        resolve();
      });
    });
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : env.IAM_PORT;
    return {
      auth,
      db,
      env,
      port,
      close: async () => {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await pool.end();
      },
    };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
