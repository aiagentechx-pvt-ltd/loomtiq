import {
  ACCESS_TOKEN_REFRESH_LEAD_MS,
  SignInError,
  createSignInSession,
  type SignInSession,
} from '../src/sign-in/session';
import type {
  AuthorizationBrowser,
  AuthorizationSecrets,
  StoredSession,
  TokenVault,
} from '../src/sign-in/ports';

const issuer = 'https://iam.example/api/auth';
const audience = 'https://api.example';
const clientId = 'loomtiq-field';
const redirectUri = 'com.loomtiq.field:/oauth/callback';
const now = new Date('2026-12-17T00:00:00.000Z');
const settings = { issuer, clientId, redirectUri, audience };

const secrets: AuthorizationSecrets = {
  codeVerifier: 'verifier-fixed',
  codeChallenge: 'challenge-fixed',
  state: 'state-fixed',
  nonce: 'nonce-fixed',
};

describe('field sign-in session', () => {
  it('F05a TC1 after the code exchange, both tokens are in the vault and in no other store', async () => {
    const accessToken = 'access-from-iam';
    const refreshToken = 'refresh-from-iam';
    const memory = memoryVault(null);
    const browser = fakeBrowser();
    const provider = scriptedIssuer({
      token: () => tokenResponse(accessToken, refreshToken),
    });
    const session = openSession(memory.vault, browser.browser, provider.fetchImpl);

    const signedIn = await session.signIn();

    expect(signedIn).toBeUndefined();
    expect(memory.current()).toEqual({
      accessToken,
      refreshToken,
      accessExpiresAt: new Date(now.getTime() + 600_000).toISOString(),
    });
    expect(browser.opened.join('\n')).not.toContain(accessToken);
    expect(browser.opened.join('\n')).not.toContain(refreshToken);
    const exchanged = provider.tokenBodies[0];
    if (!exchanged) {
      throw new Error('The code was not exchanged.');
    }
    expect(exchanged.get('grant_type')).toBe('authorization_code');
    expect(exchanged.get('code')).toBe('code-fixed');
    expect(exchanged.get('code_verifier')).toBe(secrets.codeVerifier);
    expect(memory.writes).toBe(1);
  });

  it('F05a TC2 a token near expiry is refreshed before a request, and the rotated refresh token replaces the old one', async () => {
    const memory = memoryVault({
      accessToken: 'access-current',
      refreshToken: 'refresh-old',
      accessExpiresAt: new Date(
        now.getTime() + ACCESS_TOKEN_REFRESH_LEAD_MS + 60_000,
      ).toISOString(),
    });
    const provider = scriptedIssuer({
      token: () => tokenResponse('access-rotated', 'refresh-rotated'),
    });
    const session = openSession(memory.vault, fakeBrowser().browser, provider.fetchImpl);

    expect(await session.accessToken()).toBe('access-current');
    expect(provider.tokenBodies).toHaveLength(0);

    await memory.vault.write({
      accessToken: 'access-current',
      refreshToken: 'refresh-old',
      accessExpiresAt: new Date(now.getTime() + ACCESS_TOKEN_REFRESH_LEAD_MS).toISOString(),
    });
    expect(await session.accessToken()).toBe('access-rotated');

    const refreshed = provider.tokenBodies[0];
    if (!refreshed) {
      throw new Error('The access token was not refreshed.');
    }
    expect(refreshed.get('grant_type')).toBe('refresh_token');
    expect(refreshed.get('refresh_token')).toBe('refresh-old');
    expect(refreshed.get('resource')).toBe(audience);
    expect(memory.current()).toEqual({
      accessToken: 'access-rotated',
      refreshToken: 'refresh-rotated',
      accessExpiresAt: new Date(now.getTime() + 600_000).toISOString(),
    });
  });

  it('F05a TC3 a refused refresh (invalid_grant) clears the vault and reports signed out', async () => {
    const memory = memoryVault({
      accessToken: 'access-current',
      refreshToken: 'refresh-old',
      accessExpiresAt: new Date(now.getTime() + 30_000).toISOString(),
    });
    const provider = scriptedIssuer({
      token: () => jsonResponse({ error: 'invalid_grant' }, 400),
    });
    const session = openSession(memory.vault, fakeBrowser().browser, provider.fetchImpl);

    await expect(session.accessToken()).rejects.toEqual(signedOut());
    expect(memory.current()).toBeNull();
  });

  it('F05a TC4 sign-out clears the vault even when the revoke fails, and reports the failed revoke', async () => {
    const memory = memoryVault({
      accessToken: 'access-current',
      refreshToken: 'refresh-old',
      accessExpiresAt: new Date(now.getTime() + 600_000).toISOString(),
    });
    const provider = scriptedIssuer({
      token: () => tokenResponse('unused-access', 'unused-refresh'),
      revoke: () => jsonResponse({ error: 'server_error' }, 500),
    });
    const session = openSession(memory.vault, fakeBrowser().browser, provider.fetchImpl);

    await expect(session.signOut()).resolves.toEqual({ signedOut: true, revokeFailed: true });
    expect(memory.current()).toBeNull();
    expect(provider.revokeBodies[0]?.get('token')).toBe('refresh-old');
    expect(provider.revokeBodies[0]?.get('token_type_hint')).toBe('refresh_token');
  });

  it('F05a TC5 the authorization request carries S256, prompt=login and resource', async () => {
    const memory = memoryVault(null);
    const browser = fakeBrowser();
    const provider = scriptedIssuer({
      token: () => tokenResponse('access-from-iam', 'refresh-from-iam'),
    });
    const session = openSession(memory.vault, browser.browser, provider.fetchImpl);

    await session.signIn();

    const opened = browser.opened[0];
    if (!opened) {
      throw new Error('The authorization request was not opened.');
    }
    const url = new URL(opened);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('prompt')).toBe('login');
    expect(url.searchParams.get('resource')).toBe(audience);
    expect(url.searchParams.get('code_challenge')).toBe(secrets.codeChallenge);
  });

  it('F05a TC6 two overlapping accessToken calls near expiry make one token request and the vault keeps the rotated refresh token', async () => {
    const memory = memoryVault(nearExpiry('access-current', 'refresh-old'));
    const pending = deferredResponse();
    const provider = scriptedIssuer({
      token: () => pending.response.then((response) => response.clone()),
    });
    const session = openSession(memory.vault, fakeBrowser().browser, provider.fetchImpl);
    const first = session.accessToken();
    const second = session.accessToken();
    let released = false;
    const release = () => {
      if (released) {
        return;
      }
      released = true;
      pending.release(tokenResponse('access-rotated', 'refresh-rotated'));
    };

    try {
      await untilRequested(provider.tokenBodies);
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
      expect(provider.tokenBodies).toHaveLength(1);
      expect(provider.tokenBodies[0]?.get('refresh_token')).toBe('refresh-old');
      release();
      await expect(Promise.all([first, second])).resolves.toEqual([
        'access-rotated',
        'access-rotated',
      ]);
      expect(provider.tokenBodies).toHaveLength(1);
      expect(memory.current()).toEqual({
        accessToken: 'access-rotated',
        refreshToken: 'refresh-rotated',
        accessExpiresAt: new Date(now.getTime() + 600_000).toISOString(),
      });
    } finally {
      release();
    }
  });

  it('F05a TC7 a refresh that completes after signOut writes nothing', async () => {
    const memory = memoryVault(nearExpiry('access-current', 'refresh-old'));
    const pending = deferredResponse();
    const provider = scriptedIssuer({
      token: () => pending.response.then((response) => response.clone()),
    });
    const session = openSession(memory.vault, fakeBrowser().browser, provider.fetchImpl);
    const refreshing = session.accessToken();

    try {
      await untilRequested(provider.tokenBodies);
      await expect(session.signOut()).resolves.toEqual({ signedOut: true, revokeFailed: false });
      expect(memory.current()).toBeNull();
      const writesAfterSignOut = memory.writes;
      pending.release(tokenResponse('access-late', 'refresh-late'));
      const settled = await refreshing.then(
        (accessToken) => accessToken,
        (error: unknown) => error,
      );
      expect(memory.writes).toBe(writesAfterSignOut);
      expect(memory.current()).toBeNull();
      expect(settled).toEqual(signedOut());
    } finally {
      pending.release(tokenResponse('access-late', 'refresh-late'));
    }
  });

  it('F05a a closed sign-in browser rejects with SignInError browser-closed', async () => {
    const memory = memoryVault(null);
    const provider = scriptedIssuer({
      token: () => tokenResponse('access-from-iam', 'refresh-from-iam'),
    });
    const session = openSession(memory.vault, closedBrowser(), provider.fetchImpl);

    const settled = await session.signIn().then(
      () => 'opened',
      (error: unknown) => error,
    );

    expect(settled).toBeInstanceOf(SignInError);
    if (!(settled instanceof SignInError)) {
      throw new Error('A closed sign-in browser rejected with a plain Error.');
    }
    expect(settled.code).toBe('browser-closed');
    expect(settled.message).toBe('The sign-in browser was closed before it redirected.');
    expect(memory.current()).toBeNull();
    expect(memory.writes).toBe(0);
    expect(provider.tokenBodies).toHaveLength(0);
  });
});

function signedOut(): SignInError {
  return new SignInError('signed-out', 'signed out');
}

function openSession(
  vault: TokenVault,
  browser: AuthorizationBrowser,
  fetchImpl: typeof fetch,
): SignInSession {
  return createSignInSession({
    settings,
    vault,
    browser,
    now: () => now,
    fetchImpl,
  });
}

function memoryVault(initial: StoredSession | null): {
  vault: TokenVault;
  current: () => StoredSession | null;
  writes: number;
} {
  let stored = initial;
  let writes = 0;
  const vault: TokenVault = {
    read: () => Promise.resolve(stored),
    write: (session) => {
      stored = session;
      writes += 1;
      return Promise.resolve();
    },
    clear: () => {
      stored = null;
      return Promise.resolve();
    },
  };
  return {
    vault,
    current: () => stored,
    get writes() {
      return writes;
    },
  };
}

function fakeBrowser(): { browser: AuthorizationBrowser; opened: string[] } {
  const opened: string[] = [];
  const browser: AuthorizationBrowser = {
    createSecrets: () => Promise.resolve(secrets),
    open: (authorizationUrl) => {
      opened.push(authorizationUrl);
      return Promise.resolve({ code: 'code-fixed', state: secrets.state });
    },
  };
  return { browser, opened };
}

function nearExpiry(accessToken: string, refreshToken: string): StoredSession {
  return {
    accessToken,
    refreshToken,
    accessExpiresAt: new Date(now.getTime() + ACCESS_TOKEN_REFRESH_LEAD_MS).toISOString(),
  };
}

function closedBrowser(): AuthorizationBrowser {
  return {
    createSecrets: () => Promise.resolve(secrets),
    open: () => Promise.reject(new Error('The sign-in browser was closed before it redirected.')),
  };
}

function deferredResponse(): {
  response: Promise<Response>;
  release: (response: Response) => void;
} {
  let releaseResponse: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    releaseResponse = resolve;
  });
  return {
    response,
    release: (value) => {
      releaseResponse(value);
    },
  };
}

async function untilRequested(bodies: URLSearchParams[]): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (bodies.length > 0) {
      return;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  throw new Error('The token request did not start.');
}

function scriptedIssuer(script: {
  token: (body: URLSearchParams) => Response | Promise<Response>;
  revoke?: (body: URLSearchParams) => Response | Promise<Response>;
}): { fetchImpl: typeof fetch; tokenBodies: URLSearchParams[]; revokeBodies: URLSearchParams[] } {
  const tokenBodies: URLSearchParams[] = [];
  const revokeBodies: URLSearchParams[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const url = requestUrl(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return Promise.resolve(jsonResponse(discoveryDocument()));
    }
    if (url === `${issuer}/oauth2/token`) {
      const body = formBody(init?.body);
      tokenBodies.push(body);
      return Promise.resolve(script.token(body));
    }
    if (url === `${issuer}/oauth2/revoke`) {
      const body = formBody(init?.body);
      revokeBodies.push(body);
      const revoke = script.revoke;
      return Promise.resolve(revoke ? revoke(body) : jsonResponse({}));
    }
    return Promise.reject(new Error(`Unexpected request ${url}`));
  };
  return { fetchImpl, tokenBodies, revokeBodies };
}

function discoveryDocument(): unknown {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth2/authorize`,
    token_endpoint: `${issuer}/oauth2/token`,
    revocation_endpoint: `${issuer}/oauth2/revoke`,
  };
}

function tokenResponse(accessToken: string, refreshToken: string): Response {
  return jsonResponse({
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: 600,
    token_type: 'Bearer',
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

function formBody(body: BodyInit | null | undefined): URLSearchParams {
  if (typeof body === 'string') {
    return new URLSearchParams(body);
  }
  if (body instanceof URLSearchParams) {
    return body;
  }
  throw new Error('The provider request body was not a form.');
}
