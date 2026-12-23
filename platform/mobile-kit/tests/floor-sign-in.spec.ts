import { COMMAND_TIMEOUT_MS, SignInError, createSignInSession } from '../src';
import type { AuthorizationBrowser, AuthorizationSecrets, StoredSession, TokenVault } from '../src';

const issuer = 'https://iam.example/api/auth';
const audience = 'https://api.example';
const redirectUri = 'com.loomtiq.field:/oauth/callback';
const now = new Date('2026-12-17T00:00:00.000Z');
const settings = { issuer, clientId: 'loomtiq-field', redirectUri, audience };
const badgeToken = 'lq1.badge-token-secret';
const pin = 'pin-secret-4821';
const deviceCredential = 'device-credential-secret';
const code = 'code-secret-value';
const person = { badgeToken };

function secretsFor(label: string): AuthorizationSecrets {
  return {
    codeVerifier: `verifier-${label}`,
    codeChallenge: `challenge-${label}`,
    state: `state-${label}`,
    nonce: `nonce-${label}`,
  };
}

describe('floor sign-in on a device', () => {
  it('#643 TC1 a good answer exchanges the code and writes the tokens to the vault only', async () => {
    const secrets = secretsFor('one');
    const memory = memoryVault();
    const provider = scriptedProvider({ signIn: () => redirectJson(secrets.state) });
    const session = openSession(memory.vault, [secrets], provider.fetchImpl);

    const result = await session.signInOnDevice({ deviceCredential, person, pin });

    expect(result).toEqual({ kind: 'signed-in' });
    expect(memory.current()).toEqual({
      accessToken: 'access-from-iam',
      refreshToken: 'refresh-from-iam',
      accessExpiresAt: new Date(now.getTime() + 600_000).toISOString(),
    });
    expect(memory.writes).toBe(1);
    const posted = provider.signInBodies[0];
    expect(posted).toEqual({
      deviceCredential,
      badgeToken,
      pin,
      oauth_query: `state=${secrets.state}&sig=signed`,
    });
    const exchanged = provider.tokenBodies[0];
    expect(exchanged?.get('grant_type')).toBe('authorization_code');
    expect(exchanged?.get('code')).toBe(code);
    expect(exchanged?.get('code_verifier')).toBe(secrets.codeVerifier);
    expect(exchanged?.get('resource')).toBe(audience);
    expect(provider.tokenRequests.join('\n')).not.toContain(pin);
    expect(provider.tokenRequests.join('\n')).not.toContain(badgeToken);
    expect(provider.tokenRequests.join('\n')).not.toContain(deviceCredential);
  });

  it('#643 TC1 a redirect answer with a Location header is read the same way', async () => {
    const secrets = secretsFor('one');
    const memory = memoryVault();
    const provider = scriptedProvider({
      signIn: () =>
        new Response(null, {
          status: 302,
          headers: { location: `${redirectUri}?code=${code}&state=${secrets.state}` },
        }),
    });
    const session = openSession(memory.vault, [secrets], provider.fetchImpl);

    await expect(session.signInOnDevice({ deviceCredential, person, pin })).resolves.toEqual({
      kind: 'signed-in',
    });
    expect(provider.signInInits[0]?.redirect).toBe('manual');
    expect(memory.writes).toBe(1);
  });

  it('#643 TC1 a temporary PIN returns the change ticket and writes no tokens', async () => {
    const memory = memoryVault();
    const provider = scriptedProvider({
      signIn: () => jsonResponse({ mustChangePin: true, changeTicket: 'ticket-value' }),
    });
    const session = openSession(memory.vault, [secretsFor('one')], provider.fetchImpl);

    await expect(session.signInOnDevice({ deviceCredential, person, pin })).resolves.toEqual({
      kind: 'must-change-pin',
      changeTicket: 'ticket-value',
    });
    expect(memory.writes).toBe(0);
    expect(provider.tokenBodies).toHaveLength(0);
  });

  it.each([
    ['a wrong PIN', 401, 'invalid-login'],
    ['a disabled login', 403, 'access-not-active'],
    ['a throttled attempt', 429, 'throttled'],
    ['a busy server', 503, 'server-busy'],
  ])(
    '#643 TC2 %s gives its own error code and leaves the vault alone',
    async (_name, status, expected) => {
      const memory = memoryVault();
      const provider = scriptedProvider({
        signIn: () => jsonResponse({ code: 'ACCESS_NOT_ACTIVE', message: 'refused' }, status),
      });
      const session = openSession(memory.vault, [secretsFor('one')], provider.fetchImpl);

      const failure = await session
        .signInOnDevice({ deviceCredential, person, pin })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(SignInError);
      expect(failure instanceof SignInError ? failure.code : '').toBe(expected);
      expect(memory.writes).toBe(0);
      expect(provider.tokenBodies).toHaveLength(0);
    },
  );

  it.each<[string, () => Response | Promise<Response>, (() => Response) | undefined]>([
    ['a wrong PIN', () => jsonResponse({ message: `bad ${pin} ${badgeToken}` }, 401), undefined],
    ['a throttled attempt', () => jsonResponse({ message: pin }, 429), undefined],
    ['a disabled login', () => jsonResponse({ message: badgeToken }, 403), undefined],
    ['a busy server', () => jsonResponse({ message: pin }, 503), undefined],
    [
      'an unreachable server',
      () => Promise.reject(new Error(`down ${pin} ${deviceCredential}`)),
      undefined,
    ],
    [
      'an answer with no code',
      () => jsonResponse({ url: `${redirectUri}?state=state-one` }),
      undefined,
    ],
    [
      'a redirect to another address',
      () => jsonResponse({ url: `https://evil.example/?code=${code}&state=state-one` }),
      undefined,
    ],
    [
      'a token request that is refused',
      () => redirectJson('state-one'),
      () => jsonResponse({ error: `x ${code}` }, 400),
    ],
  ])('#643 TC3 %s leaves no secret in the error text', async (_name, answer, token) => {
    const secrets = secretsFor('one');
    const provider = scriptedProvider({ signIn: answer, token });
    const session = openSession(memoryVault().vault, [secrets], provider.fetchImpl);

    const failure = await session
      .signInOnDevice({ deviceCredential, person, pin })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SignInError);
    if (!(failure instanceof SignInError)) {
      throw new Error('Expected a SignInError.');
    }
    for (const secret of [
      pin,
      badgeToken,
      deviceCredential,
      code,
      secrets.codeVerifier,
      secrets.state,
    ]) {
      expect(failure.message).not.toContain(secret);
    }
  });

  it.each<[string, () => Response]>([
    [
      'a redirect to another host',
      () =>
        new Response(null, {
          status: 302,
          headers: { location: `https://evil.example/cb?code=${code}&state=state-one` },
        }),
    ],
    ['a body that is not JSON', () => new Response('<html>', { status: 200 })],
    ['a server error', () => jsonResponse({ message: 'boom' }, 500)],
    ['a 403 with another code', () => jsonResponse({ code: 'ORIGIN_NOT_ALLOWED' }, 403)],
  ])('#643 TC2 %s is refused as provider-failed with no write', async (_name, answer) => {
    const memory = memoryVault();
    const provider = scriptedProvider({ signIn: answer });
    const session = openSession(memory.vault, [secretsFor('one')], provider.fetchImpl);

    const failure = await session
      .signInOnDevice({ deviceCredential, person, pin })
      .catch((error: unknown) => error);

    expect(failure instanceof SignInError ? failure.code : '').toBe('provider-failed');
    expect(memory.writes).toBe(0);
    expect(provider.tokenBodies).toHaveLength(0);
  });

  it('#643 TC2 an answer whose body never arrives fails as provider-failed after the limit, and the session accepts the next call', async () => {
    vi.useFakeTimers();
    try {
      const memory = memoryVault();
      let attempt = 0;
      const provider = scriptedProvider({
        signIn: () => {
          attempt += 1;
          return attempt === 1
            ? new Response(new ReadableStream({ start: () => undefined }), { status: 200 })
            : redirectJson('state-two');
        },
      });
      const session = openSession(
        memory.vault,
        [secretsFor('one'), secretsFor('two')],
        provider.fetchImpl,
      );

      const hung = session
        .signInOnDevice({ deviceCredential, person, pin })
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS);

      const failure = await hung;
      expect(failure instanceof SignInError ? failure.code : '').toBe('provider-failed');
      await expect(session.signInOnDevice({ deviceCredential, person, pin })).resolves.toEqual({
        kind: 'signed-in',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('#643 TC1 the authorise request and the floor post send no cookies', async () => {
    const secrets = secretsFor('one');
    const provider = scriptedProvider({ signIn: () => redirectJson(secrets.state) });
    const session = openSession(memoryVault().vault, [secrets], provider.fetchImpl);

    await session.signInOnDevice({ deviceCredential, person, pin });

    expect(provider.signInInits[0]?.credentials).toBe('omit');
    expect(provider.authorizeInits[0]?.credentials).toBe('omit');
  });

  it('#643 TC4 a redirect state that differs from the request is refused and nothing is exchanged', async () => {
    const memory = memoryVault();
    const provider = scriptedProvider({ signIn: () => redirectJson('state-of-another-request') });
    const session = openSession(memory.vault, [secretsFor('one')], provider.fetchImpl);

    const failure = await session
      .signInOnDevice({ deviceCredential, person, pin })
      .catch((error: unknown) => error);

    expect(failure instanceof SignInError ? failure.code : '').toBe('state-mismatch');
    expect(provider.tokenBodies).toHaveLength(0);
    expect(memory.writes).toBe(0);
  });

  it('#643 TC5 the browser sign-in is unchanged: it still opens the browser and exchanges its code', async () => {
    const secrets = secretsFor('one');
    const memory = memoryVault();
    const provider = scriptedProvider({ signIn: () => redirectJson(secrets.state) });
    const opened: string[] = [];
    const browser: AuthorizationBrowser = {
      createSecrets: () => Promise.resolve(secrets),
      open: (url) => {
        opened.push(url);
        return Promise.resolve({ code, state: secrets.state });
      },
    };
    const session = createSignInSession({
      settings,
      vault: memory.vault,
      browser,
      fetchImpl: provider.fetchImpl,
      now: () => now,
    });

    await session.signIn();

    expect(opened).toHaveLength(1);
    expect(provider.signInBodies).toHaveLength(0);
    expect(memory.writes).toBe(1);
  });

  it('#643 TC6 a retry by the same person starts a new request with new state each time', async () => {
    const first = secretsFor('first');
    const second = secretsFor('second');
    const memory = memoryVault();
    let attempt = 0;
    const provider = scriptedProvider({
      signIn: () => {
        attempt += 1;
        return attempt === 1 ? jsonResponse({}, 401) : redirectJson(second.state);
      },
    });
    const session = openSession(memory.vault, [first, second], provider.fetchImpl);

    await session.signInOnDevice({ deviceCredential, person, pin }).catch(() => undefined);
    await session.signInOnDevice({ deviceCredential, person, pin });

    expect(provider.authorizeStates).toEqual([first.state, second.state]);
    expect(provider.signInBodies.map((body) => body.oauth_query)).toEqual([
      `state=${first.state}&sig=signed`,
      `state=${second.state}&sig=signed`,
    ]);
    expect(provider.tokenBodies[0]?.get('code_verifier')).toBe(second.codeVerifier);
  });
});

describe('setting a PIN on a device', () => {
  const newPin = 'new-pin-secret-7305';
  const changeTicket = 'change-ticket-secret';
  const setPin = { deviceCredential, changeTicket, newPin };

  async function failureOf(call: Promise<unknown>): Promise<SignInError> {
    const failure = await call.catch((error: unknown) => error);
    if (!(failure instanceof SignInError)) {
      throw new Error(`Expected a SignInError, got ${String(failure)}.`);
    }
    return failure;
  }

  it('#647 TC4 a good new PIN signs the person in: the code is exchanged and the vault written', async () => {
    const secrets = secretsFor('one');
    const memory = memoryVault();
    const provider = scriptedProvider({ signIn: () => redirectJson(secrets.state) });
    const session = openSession(memory.vault, [secrets], provider.fetchImpl);

    await session.setPinOnDevice(setPin);

    expect(provider.signInUrls).toEqual([`${issuer}/sign-in/floor/set-pin`]);
    expect(provider.signInBodies).toEqual([
      { deviceCredential, changeTicket, newPin, oauth_query: `state=${secrets.state}&sig=signed` },
    ]);
    expect(provider.tokenBodies[0]?.get('code_verifier')).toBe(secrets.codeVerifier);
    expect(memory.current()?.accessToken).toBe('access-from-iam');
  });

  it.each([
    ['PIN_WRONG_LENGTH', 400, 'pin-wrong-length'],
    ['PIN_TOO_SIMPLE', 400, 'pin-too-simple'],
    ['PIN_SAME_AS_TEMPORARY', 400, 'pin-same-as-temporary'],
    ['CHANGE_EXPIRED', 401, 'pin-change-refused'],
    ['ACCESS_NOT_ACTIVE', 403, 'access-not-active'],
    ['SERVER_BUSY', 503, 'server-busy'],
  ])(
    '#647 TC4 the refusal %s says that no PIN was set and why',
    async (answerCode, status, expected) => {
      const memory = memoryVault();
      const provider = scriptedProvider({
        signIn: () => jsonResponse({ code: answerCode, message: newPin }, status),
      });
      const session = openSession(memory.vault, [secretsFor('one')], provider.fetchImpl);

      const failure = await failureOf(session.setPinOnDevice(setPin));

      expect(failure.code).toBe(expected);
      expect(failure.message).not.toContain(newPin);
      expect(memory.writes).toBe(0);
    },
  );

  it.each<[string, () => Response | Promise<Response>, (() => Response) | undefined]>([
    ['no answer', () => Promise.reject(new Error(`down ${newPin}`)), undefined],
    [
      'a 401 after the PIN was stored',
      () => jsonResponse({ code: 'INVALID_LOGIN' }, 401),
      undefined,
    ],
    ['a fault of the server', () => new Response('<html>', { status: 502 }), undefined],
    [
      'a token request that fails',
      () => redirectJson('state-one'),
      () => jsonResponse({ error: 'server_error' }, 500),
    ],
    [
      'a token request that must wait',
      () => redirectJson('state-one'),
      () => new Response('{}', { status: 429 }),
    ],
  ])(
    '#647 TC4 after %s the PIN may be set, and the error says so',
    async (_name, answer, token) => {
      const provider = scriptedProvider({ signIn: answer, token });
      const session = openSession(memoryVault().vault, [secretsFor('one')], provider.fetchImpl);

      const failure = await failureOf(session.setPinOnDevice(setPin));

      expect(failure.code).toBe('pin-result-unknown');
      for (const secret of [newPin, changeTicket, deviceCredential]) {
        expect(failure.message).not.toContain(secret);
      }
    },
  );

  it('#647 TC4 with no network before the PIN is sent, no PIN was set', async () => {
    const session = openSession(memoryVault().vault, [secretsFor('one')], () =>
      Promise.reject(new TypeError('Network request failed')),
    );
    expect((await failureOf(session.setPinOnDevice(setPin))).code).toBe('provider-failed');
  });

  it.each([
    ['Retry-After', '60', 60],
    ['X-Retry-After', '8', 8],
    ['X-Retry-After', 'soon', undefined],
  ])('#647 TC3 a 429 with %s: %s says how long to wait', async (header, value, expected) => {
    const provider = scriptedProvider({
      signIn: () => new Response('{}', { status: 429, headers: { [header]: value } }),
    });
    const session = openSession(
      memoryVault().vault,
      [secretsFor('one'), secretsFor('two')],
      provider.fetchImpl,
    );

    const signInFailure = await failureOf(
      session.signInOnDevice({ deviceCredential, person, pin }),
    );
    const setPinFailure = await failureOf(session.setPinOnDevice(setPin));

    expect(signInFailure).toMatchObject({ code: 'throttled', retryAfterSeconds: expected });
    expect(setPinFailure).toMatchObject({ code: 'throttled', retryAfterSeconds: expected });
  });

  const tooMany = () => new Response('{}', { status: 429, headers: { 'X-Retry-After': '20' } });
  it.each([
    ['the start of the sign-in', { signIn: () => redirectJson('state-one'), authorize: tooMany }],
    ['the token request', { signIn: () => redirectJson('state-one'), token: tooMany }],
  ])('#647 TC3 a 429 to %s says how long to wait too', async (_name, script) => {
    const session = openSession(
      memoryVault().vault,
      [secretsFor('one')],
      scriptedProvider(script).fetchImpl,
    );
    const failure = await failureOf(session.signInOnDevice({ deviceCredential, person, pin }));
    expect(failure).toMatchObject({ code: 'throttled', retryAfterSeconds: 20 });
  });
});

function redirectJson(state: string): Response {
  return jsonResponse({ url: `${redirectUri}?code=${code}&state=${state}` });
}

function openSession(
  vault: TokenVault,
  secretsInOrder: AuthorizationSecrets[],
  fetchImpl: typeof fetch,
) {
  const queue = [...secretsInOrder];
  const browser: AuthorizationBrowser = {
    createSecrets: () => {
      const next = queue.shift();
      return next ? Promise.resolve(next) : Promise.reject(new Error('No secrets left.'));
    },
    open: () => Promise.reject(new Error('The device sign-in must not open a browser.')),
  };
  return createSignInSession({ settings, vault, browser, fetchImpl, now: () => now });
}

function memoryVault(): {
  vault: TokenVault;
  current: () => StoredSession | null;
  writes: number;
} {
  let stored: StoredSession | null = null;
  const state = {
    writes: 0,
    current: () => stored,
    vault: {
      read: () => Promise.resolve(stored),
      write: (session: StoredSession) => {
        stored = session;
        state.writes += 1;
        return Promise.resolve();
      },
      clear: () => {
        stored = null;
        return Promise.resolve();
      },
    } satisfies TokenVault,
  };
  return state;
}

function scriptedProvider(script: {
  authorize?: () => Response;
  signIn: () => Response | Promise<Response>;
  token?: (() => Response) | undefined;
}) {
  const state = {
    signInUrls: [] as string[],
    signInBodies: [] as Record<string, unknown>[],
    signInInits: [] as (RequestInit | undefined)[],
    tokenBodies: [] as URLSearchParams[],
    tokenRequests: [] as string[],
    authorizeStates: [] as string[],
    authorizeInits: [] as (RequestInit | undefined)[],
  };
  const fetchImpl: typeof fetch = (input, init) => {
    const url = new Request(input).url;
    if (url.endsWith('/.well-known/openid-configuration')) {
      return Promise.resolve(jsonResponse(discoveryDocument()));
    }
    if (url.includes('/oauth2/authorize')) {
      const requestState = new URL(url).searchParams.get('state') ?? '';
      state.authorizeStates.push(requestState);
      state.authorizeInits.push(init);
      return Promise.resolve(
        script.authorize?.() ?? jsonResponse({ url: `/sign-in?state=${requestState}&sig=signed` }),
      );
    }
    if (url.endsWith('/sign-in/floor') || url.endsWith('/sign-in/floor/set-pin')) {
      state.signInUrls.push(url);
      state.signInInits.push(init);
      state.signInBodies.push(parseJsonRecord(init?.body));
      return Promise.resolve(script.signIn());
    }
    const body = String(init?.body ?? '');
    state.tokenRequests.push(body);
    state.tokenBodies.push(new URLSearchParams(body));
    return Promise.resolve(
      script.token?.() ??
        jsonResponse({
          access_token: 'access-from-iam',
          refresh_token: 'refresh-from-iam',
          expires_in: 600,
          token_type: 'Bearer',
        }),
    );
  };
  return { ...state, fetchImpl };
}

function parseJsonRecord(body: BodyInit | null | undefined): Record<string, unknown> {
  const parsed: unknown = JSON.parse(String(body ?? '{}'));
  return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
}

function discoveryDocument(): unknown {
  const endpoint = (name: string) => `${issuer}/oauth2/${name}`;
  return {
    issuer,
    authorization_endpoint: endpoint('authorize'),
    token_endpoint: endpoint('token'),
    revocation_endpoint: endpoint('revoke'),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}
