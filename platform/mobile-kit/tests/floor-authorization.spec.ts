import { READ_TIMEOUT_MS, SignInError, startFloorAuthorization } from '../src';
import type { AuthorizationSecrets } from '../src';

const issuer = 'https://iam.example/api/auth';
const settings = {
  clientId: 'loomtiq-field',
  redirectUri: 'com.loomtiq.field:/oauth/callback',
  audience: 'https://api.example',
};
const secrets: AuthorizationSecrets = {
  codeVerifier: 'verifier-secret-value',
  codeChallenge: 'challenge-fixed',
  state: 'state-secret-value',
  nonce: 'nonce-fixed',
};
const signedQuery = `client_id=loomtiq-field&scope=openid%20offline_access&state=${secrets.state}&sig=a%7Eb%2Bc`;
const signInPath = `/sign-in?${signedQuery}`;
const signInPage = `https://iam.example${signInPath}`;

describe('floor authorization start', () => {
  it('#642 TC1 the call carries the PKCE challenge, state, nonce, resource and the native client id', async () => {
    const provider = scriptedProvider(() => jsonResponse({ url: signInPage }));

    await startFloorAuthorization({
      issuer,
      settings,
      secrets: { createSecrets: () => Promise.resolve(secrets) },
      fetchImpl: provider.fetchImpl,
    });

    const sent = new URL(provider.authorizeUrls[0] ?? '');
    expect(sent.origin + sent.pathname).toBe('https://iam.example/api/auth/oauth2/authorize');
    expect(sent.searchParams.get('code_challenge')).toBe(secrets.codeChallenge);
    expect(sent.searchParams.get('code_challenge_method')).toBe('S256');
    expect(sent.searchParams.get('state')).toBe(secrets.state);
    expect(sent.searchParams.get('nonce')).toBe(secrets.nonce);
    expect(sent.searchParams.get('resource')).toBe(settings.audience);
    expect(sent.searchParams.get('client_id')).toBe(settings.clientId);
    expect(sent.searchParams.get('code_verifier')).toBeNull();
    expect(provider.authorizeInits[0]?.redirect).toBe('manual');
  });

  it.each([
    ['a redirect answer', () => redirectResponse(signInPage)],
    ['a relative redirect answer', () => redirectResponse(signInPath)],
    ["IAM's JSON answer with a relative url", () => jsonResponse({ url: signInPath })],
    ['a JSON answer with an absolute url', () => jsonResponse({ url: signInPage })],
  ])(
    '#642 TC2 %s returns the signed query, the state from IAM and the secrets',
    async (_name, answer) => {
      const provider = scriptedProvider(answer);

      const started = await startFloorAuthorization({
        issuer,
        settings,
        secrets: { createSecrets: () => Promise.resolve(secrets) },
        fetchImpl: provider.fetchImpl,
      });

      expect(started).toEqual({ signedQuery, state: secrets.state, secrets });
    },
  );

  it.each([
    ['a refused answer', () => jsonResponse({ error: 'invalid_request' }, 400)],
    ['an answer with no url', () => jsonResponse({ other: true })],
    ['an answer that is not JSON', () => new Response('<html>', { status: 200 })],
    [
      'a request with no signature',
      () => jsonResponse({ url: 'https://iam.example/sign-in?state=s' }),
    ],
    ['a request with no state', () => jsonResponse({ url: 'https://iam.example/sign-in?sig=x' })],
    [
      'an absolute url on another host',
      () => jsonResponse({ url: `https://other.example${signInPath}` }),
    ],
    [
      'a url on http where the endpoint is https',
      () => jsonResponse({ url: `http://iam.example${signInPath}` }),
    ],
    [
      'a custom scheme url',
      () => jsonResponse({ url: `com.loomtiq.field:/oauth/callback?${signedQuery}` }),
    ],
    ['an unreachable server', () => Promise.reject(new Error(`down ${secrets.state}`))],
  ])(
    '#642 TC3 %s fails as provider-failed without a secret in the message',
    async (_name, answer) => {
      const provider = scriptedProvider(answer);

      const failure = await startFloorAuthorization({
        issuer,
        settings,
        secrets: { createSecrets: () => Promise.resolve(secrets) },
        fetchImpl: provider.fetchImpl,
      }).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(SignInError);
      if (!(failure instanceof SignInError)) {
        throw new Error('Expected a SignInError.');
      }
      expect(failure.code).toBe('provider-failed');
      for (const secret of [
        secrets.codeVerifier,
        secrets.state,
        secrets.codeChallenge,
        secrets.nonce,
      ]) {
        expect(failure.message).not.toContain(secret);
      }
    },
  );

  it('#642 TC3 an answer whose state differs from the sent one fails as state-mismatch', async () => {
    const provider = scriptedProvider(() =>
      jsonResponse({ url: signInPath.replace(secrets.state, 'state-of-another-request') }),
    );

    const failure = await startFloorAuthorization({
      issuer,
      settings,
      secrets: { createSecrets: () => Promise.resolve(secrets) },
      fetchImpl: provider.fetchImpl,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SignInError);
    expect(failure instanceof SignInError ? failure.code : '').toBe('state-mismatch');
  });

  it('#642 TC3 a server that never answers the authorization request fails as provider-failed after the read limit', async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl: typeof fetch = (input) =>
        requestUrl(input).endsWith('/.well-known/openid-configuration')
          ? Promise.resolve(jsonResponse(discoveryDocument()))
          : new Promise<Response>(() => undefined);
      const started = startFloorAuthorization({
        issuer,
        settings,
        secrets: { createSecrets: () => Promise.resolve(secrets) },
        fetchImpl,
      }).catch((error: unknown) => error);

      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);

      const failure = await started;
      expect(failure instanceof SignInError ? failure.code : '').toBe('provider-failed');
    } finally {
      vi.useRealTimers();
    }
  });
});

function scriptedProvider(authorize: () => Response | Promise<Response>): {
  fetchImpl: typeof fetch;
  authorizeUrls: string[];
  authorizeInits: (RequestInit | undefined)[];
} {
  const authorizeUrls: string[] = [];
  const authorizeInits: (RequestInit | undefined)[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const url = requestUrl(input);
    if (url.endsWith('/.well-known/openid-configuration')) {
      return Promise.resolve(jsonResponse(discoveryDocument()));
    }
    authorizeUrls.push(url);
    authorizeInits.push(init);
    return Promise.resolve(authorize());
  };
  return { fetchImpl, authorizeUrls, authorizeInits };
}

function discoveryDocument(): unknown {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth2/authorize`,
    token_endpoint: `${issuer}/oauth2/token`,
    revocation_endpoint: `${issuer}/oauth2/revoke`,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function redirectResponse(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}
