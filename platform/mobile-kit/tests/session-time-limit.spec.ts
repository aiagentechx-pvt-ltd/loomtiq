import {
  ACCESS_TOKEN_REFRESH_LEAD_MS,
  REFRESH_TIMEOUT_MS,
  createSignInSession,
} from '../src/sign-in/session';
import type { SignInSession } from '../src/sign-in/session';
import type { StoredSession, TokenVault } from '../src/sign-in/ports';
import { READ_TIMEOUT_MS } from '../src/api/field-api';

const issuer = 'https://iam.example/api/auth';
const now = new Date('2026-12-17T00:00:00.000Z');
const settings = {
  issuer,
  clientId: 'loomtiq-field',
  redirectUri: 'com.loomtiq.field:/oauth/callback',
  audience: 'https://api.example',
};
const nearExpiry: StoredSession = {
  accessToken: 'access-current',
  refreshToken: 'refresh-old',
  accessExpiresAt: new Date(now.getTime() + ACCESS_TOKEN_REFRESH_LEAD_MS).toISOString(),
};

type TokenAnswer = () => Promise<Response>;

describe('#901 sign-in service time limit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('#901 TC1 a refresh that never answers fails as a network error after the limit, and the next request starts a new one', async () => {
    const provider = openProvider([
      silent,
      () => Promise.resolve(tokens('access-new', 'refresh-new')),
    ]);
    const session = provider.session;

    const hung = settle(session.accessToken());
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS - 1);
    expect(provider.tokenBodies).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await hung).toMatchObject({ code: 'provider-failed' });
    expect(await session.accessToken()).toBe('access-new');
    expect(provider.tokenBodies).toHaveLength(2);
  });

  it('#901 TC1 a refresh whose body never arrives fails as a network error after the limit', async () => {
    const provider = openProvider([() => Promise.resolve(neverEndingBody())]);

    const hung = settle(provider.session.accessToken());
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);

    expect(await hung).toMatchObject({ code: 'provider-failed' });
  });

  it('#901 TC1 a discovery that never answers fails as a network error after the read limit', async () => {
    const provider = openProvider([], { discoveryHangs: true });

    const hung = settle(provider.session.accessToken());
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);

    expect(await hung).toMatchObject({ code: 'provider-failed' });
    expect(provider.tokenBodies).toHaveLength(0);
  });

  it('#901 TC2 after a refresh that timed out before reaching the server the session is still stored and the next refresh succeeds with the same refresh token', async () => {
    const provider = openProvider([
      silent,
      () => Promise.resolve(tokens('access-new', 'refresh-new')),
    ]);

    const hung = settle(provider.session.accessToken());
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);
    await hung;

    expect(provider.vault.current()).toEqual(nearExpiry);
    expect(await provider.session.accessToken()).toBe('access-new');
    expect(provider.tokenBodies[1]?.get('refresh_token')).toBe('refresh-old');
  });

  it('#901 TC3 requests waiting on the same refresh all end with it, on one token request', async () => {
    const provider = openProvider([silent]);

    const waiting = [
      settle(provider.session.accessToken()),
      settle(provider.session.accessToken()),
      settle(provider.session.accessToken()),
    ];
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);

    const ended = await Promise.all(waiting);
    expect(ended.map((error) => error?.code)).toEqual([
      'provider-failed',
      'provider-failed',
      'provider-failed',
    ]);
    expect(provider.tokenBodies).toHaveLength(1);
  });

  it('after a timed-out refresh the server had already rotated, the next refresh is refused and the person must sign in again, once', async () => {
    const provider = openProvider([silent, () => Promise.resolve(refused())]);

    const hung = settle(provider.session.accessToken());
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);
    await hung;
    const refusal = await settle(provider.session.accessToken());
    const later = await settle(provider.session.accessToken());

    expect(refusal).toMatchObject({ code: 'signed-out' });
    expect(later).toMatchObject({ code: 'signed-out' });
    expect(provider.vault.current()).toBeNull();
    expect(provider.tokenBodies).toHaveLength(2);
  });

  it('#647 TC3 a refresh told to wait fails like any other one, and the next request tries again', async () => {
    const provider = openProvider([
      () => Promise.resolve(new Response('{}', { status: 429 })),
      () => Promise.resolve(tokens('access-new', 'refresh-new')),
    ]);
    await expect(provider.session.accessToken()).rejects.toMatchObject({ code: 'provider-failed' });
    await expect(provider.session.accessToken()).resolves.toBe('access-new');
  });
});

const silent: TokenAnswer = () => new Promise<Response>(() => undefined);

async function settle(pending: Promise<string>): Promise<{ code?: string } | undefined> {
  try {
    await pending;
    return undefined;
  } catch (error) {
    return error instanceof Error && 'code' in error && typeof error.code === 'string'
      ? { code: error.code }
      : { code: undefined };
  }
}

function openProvider(
  answers: TokenAnswer[],
  options: { discoveryHangs?: boolean } = {},
): {
  session: SignInSession;
  vault: { current: () => StoredSession | null };
  tokenBodies: URLSearchParams[];
} {
  let stored: StoredSession | null = nearExpiry;
  const tokenBodies: URLSearchParams[] = [];
  const vault: TokenVault = {
    read: () => Promise.resolve(stored),
    write: (session) => {
      stored = session;
      return Promise.resolve();
    },
    clear: () => {
      stored = null;
      return Promise.resolve();
    },
  };
  const fetchImpl: typeof fetch = (input, init) => {
    const url = String(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return options.discoveryHangs
        ? new Promise<Response>(() => undefined)
        : Promise.resolve(json(discovery()));
    }
    tokenBodies.push(new URLSearchParams(String(init?.body)));
    const answer = answers[tokenBodies.length - 1];
    if (!answer) {
      return Promise.reject(new Error(`Unexpected token request ${tokenBodies.length}`));
    }
    return answer();
  };
  const session = createSignInSession({
    settings,
    vault,
    browser: {
      createSecrets: () => Promise.reject(new Error('not used')),
      open: () => Promise.reject(new Error('not used')),
    },
    now: () => now,
    fetchImpl,
  });
  return { session, vault: { current: () => stored }, tokenBodies };
}

function discovery(): unknown {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth2/authorize`,
    token_endpoint: `${issuer}/oauth2/token`,
    revocation_endpoint: `${issuer}/oauth2/revoke`,
  };
}

function tokens(accessToken: string, refreshToken: string): Response {
  return json({
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: 600,
    token_type: 'Bearer',
  });
}

function refused(): Response {
  return json({ error: 'invalid_grant' }, 400);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function neverEndingBody(): Response {
  return new Response(new ReadableStream({ start: () => undefined }), { status: 200 });
}
