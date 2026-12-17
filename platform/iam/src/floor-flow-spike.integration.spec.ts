import { createServer } from 'node:http';
import * as oauth from 'oauth4webapi';
import { ensureDatabase } from './ensure-database.sql-escape.js';
import { loadEnv } from './env.js';
import { startIam, type RunningIam } from './server.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

const secret = 'local-only-iam-secret-change-me-now';
const audience = 'http://localhost:3000';
const nativeClientId = 'loomtiq-field';
const nativeRedirectUri = 'com.loomtiq.field:/oauth/callback';
const seedCode = 'EMP-0001';
const seedPassword = 'seed-password';

type StartedRequest = {
  oauthQuery: string;
  body: unknown;
  state: string;
  codeVerifier: string;
  status: number;
  location: string | null;
  setCookies: string[];
};

describe('floor sign-in spike: an authorisation request without a browser', () => {
  let running: RunningIam;
  let base: string;
  let as: oauth.AuthorizationServer;

  beforeAll(async () => {
    const adminUrl = externalAdminUrl(process.env);
    if (!adminUrl) {
      throw new Error('set MIGRATION_DATABASE_URL or IAM_TEST_DATABASE_URL for the spike');
    }
    const databaseUrl = await ensureDatabase(adminUrl, testDatabaseName(process.env));
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    running = await startIam(
      loadEnv({
        NODE_ENV: 'development',
        IAM_PORT: String(port),
        IAM_DATABASE_URL: databaseUrl,
        BETTER_AUTH_SECRET: secret,
        IAM_BASE_URL: base,
        IAM_WEB_CLIENT_ID: 'loomtiq-web',
        IAM_NATIVE_CLIENT_ID: nativeClientId,
        IAM_NATIVE_REDIRECT_URIS: nativeRedirectUri,
        IAM_DISPLAY_NAME: 'loomtiq',
        IAM_WEB_REDIRECT_URIS: `${base}/oidc-callback`,
        IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${base}/signed-out`,
        IAM_API_AUDIENCE: audience,
        IAM_TRUSTED_ORIGINS: `${base},http://localhost:${port}`,
        IAM_SEED_LOGIN_ID: seedCode,
        IAM_SEED_HOSTS: '127.0.0.1',
        IAM_SEED_PASSWORD: seedPassword,
        IAM_SEED_ORG_SLUG: 'demo',
        IAM_SEED_ORG_NAME: 'Demo',
      }),
    );
    const issuer = new URL(`${base}/api/auth`);
    as = await oauth
      .discoveryRequest(issuer, { [oauth.allowInsecureRequests]: true })
      .then((response) => oauth.processDiscoveryResponse(issuer, response));
  });

  afterAll(async () => {
    await running?.close();
  });

  async function startRequest(): Promise<StartedRequest> {
    const codeVerifier = oauth.generateRandomCodeVerifier();
    const state = oauth.generateRandomState();
    if (!as.authorization_endpoint) {
      throw new Error('discovery document is missing authorization_endpoint');
    }
    const url = new URL(as.authorization_endpoint);
    url.searchParams.set('client_id', nativeClientId);
    url.searchParams.set('redirect_uri', nativeRedirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid offline_access');
    url.searchParams.set('code_challenge', await oauth.calculatePKCECodeChallenge(codeVerifier));
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);
    url.searchParams.set('resource', audience);
    url.searchParams.set('prompt', 'login');
    // A plain request: no cookie jar, no HTML accept header, and the redirect is not followed.
    const response = await fetch(url, { redirect: 'manual' });
    const location = response.headers.get('location');
    const body: unknown = location ? null : await response.json().catch(() => null);
    const signInPath = location ?? (isRedirectBody(body) ? body.url : '');
    const oauthQuery = new URL(signInPath, base).search.replace(/^\?/, '');
    return {
      oauthQuery,
      body,
      state,
      codeVerifier,
      status: response.status,
      location,
      setCookies: response.headers.getSetCookie(),
    };
  }

  /** The sign-in call of the app: JSON, the request's signed query, and no cookies. */
  function signIn(oauthQuery: string): Promise<Response> {
    return fetch(`${base}/api/auth/sign-in/employee-code`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/json', accept: 'application/json', origin: base },
      body: JSON.stringify({
        employeeCode: seedCode,
        password: seedPassword,
        oauth_query: oauthQuery,
      }),
    });
  }

  async function redirectUrl(response: Response): Promise<URL> {
    const body: unknown = await response.json();
    if (!isRedirectBody(body)) {
      throw new Error(`sign-in answer has no url: ${response.status} ${JSON.stringify(body)}`);
    }
    return new URL(body.url, base);
  }

  function exchange(code: string, codeVerifier: string): Promise<Response> {
    return fetch(`${base}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: nativeClientId,
        code,
        code_verifier: codeVerifier,
        redirect_uri: nativeRedirectUri,
        resource: audience,
      }),
    });
  }

  it('IAM-SP1 TC1 a plain authorisation request is answered with a redirect to the sign-in page and a signed query', async () => {
    const started = await startRequest();
    // Without an HTML accept header the provider answers 200 with a JSON redirect, not a 302.
    expect(started.status).toBe(200);
    expect(started.location).toBeNull();
    expect(started.body).toMatchObject({
      redirect: true,
      url: expect.stringMatching(/^\/sign-in\?/),
    });
    const query = new URLSearchParams(started.oauthQuery);
    expect(query.get('sig')).toBeTruthy();
    expect(query.get('state')).toBe(started.state);
    expect(started.setCookies).toEqual([]);
  });

  it('IAM-SP1 TC2 the sign-in call with the signed query and no cookies answers with the custom-scheme redirect, a code and the original state', async () => {
    const started = await startRequest();
    const answer = await signIn(started.oauthQuery);
    expect(answer.status).toBe(200);
    const redirect = await redirectUrl(answer);
    expect(redirect.href.startsWith(nativeRedirectUri)).toBe(true);
    expect(redirect.searchParams.get('code')).toBeTruthy();
    expect(redirect.searchParams.get('state')).toBe(started.state);
  });

  it('IAM-SP1 TC3 the code is exchanged with the right verifier for access and refresh tokens', async () => {
    const started = await startRequest();
    const redirect = await redirectUrl(await signIn(started.oauthQuery));
    const token = await exchange(redirect.searchParams.get('code') ?? '', started.codeVerifier);
    const body: unknown = await token.json();
    expect(token.status).toBe(200);
    expect(body).toMatchObject({
      access_token: expect.any(String),
      refresh_token: expect.any(String),
    });
  });

  it('IAM-SP1 TC4 the code is refused with a wrong verifier', async () => {
    const started = await startRequest();
    const redirect = await redirectUrl(await signIn(started.oauthQuery));
    const wrong = await exchange(
      redirect.searchParams.get('code') ?? '',
      oauth.generateRandomCodeVerifier(),
    );
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    expect(await wrong.text()).not.toContain('access_token');
  });

  it('IAM-SP1 TC5 a changed state or a reused code is refused', async () => {
    const started = await startRequest();
    const tampered = started.oauthQuery.replace(
      `state=${started.state}`,
      `state=${oauth.generateRandomState()}`,
    );
    expect(tampered).not.toBe(started.oauthQuery);
    const refused = await signIn(tampered);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'invalid_signature' });

    const redirect = await redirectUrl(await signIn(started.oauthQuery));
    const code = redirect.searchParams.get('code') ?? '';
    expect((await exchange(code, started.codeVerifier)).status).toBe(200);
    const reused = await exchange(code, started.codeVerifier);
    expect(reused.status).toBeGreaterThanOrEqual(400);
  });
});

function isRedirectBody(value: unknown): value is { url: string } {
  return (
    typeof value === 'object' && value !== null && 'url' in value && typeof value.url === 'string'
  );
}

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
