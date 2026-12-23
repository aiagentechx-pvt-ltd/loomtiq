import { READ_TIMEOUT_MS } from '../src/api/field-api';
import type { StoredSession, TokenVault } from '../src/sign-in/ports';
import { createSignInSession } from '../src/sign-in/session';

const issuer = 'https://iam.example/api/auth';
const now = new Date('2026-12-17T00:10:00.000Z');
const secondsAgo = (seconds: number) => new Date(now.getTime() - seconds * 1000);
const signedInSession: StoredSession = {
  accessToken: 'access-current',
  refreshToken: 'refresh-current',
  accessExpiresAt: new Date(now.getTime() + 600_000).toISOString(),
};

interface Report {
  url: string;
  init: RequestInit | undefined;
}

function sessionWith(stored: StoredSession | null, answer: () => Promise<Response>) {
  let held = stored;
  const reports: Report[] = [];
  const vault: TokenVault = {
    read: async () => held,
    write: async (session) => {
      held = session;
    },
    clear: async () => {
      held = null;
    },
  };
  const session = createSignInSession({
    settings: {
      issuer: `${issuer}/`,
      clientId: 'loomtiq-field',
      redirectUri: 'com.loomtiq.field:/oauth/callback',
      audience: 'https://api.example',
    },
    vault,
    browser: {
      createSecrets: () => Promise.reject(new Error('not used')),
      open: () => Promise.reject(new Error('not used')),
    },
    now: () => now,
    fetchImpl: (url, init) => {
      reports.push({ url: String(url), init });
      return answer();
    },
  });
  return { session, reports, held: () => held };
}

const answering = (status: number) => () => Promise.resolve(new Response('{}', { status }));

describe('#641 activity report', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('#641 TC11 tells the sign-in service how long ago the person was active, with no cookie and no redirect', async () => {
    const { session, reports } = sessionWith(signedInSession, answering(200));

    await session.reportActivity(secondsAgo(12));

    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      url: `${issuer}/floor/activity`,
      init: { method: 'POST', credentials: 'omit', redirect: 'manual' },
    });
    expect(JSON.parse(String(reports[0]?.init?.body))).toEqual({
      refreshToken: 'refresh-current',
      idleSeconds: 12,
    });
  });

  it.each([
    ['part of a second counts as a whole one', 0.2, 1],
    ['a clock that was set back reports activity now', -60, 0],
  ])('#641 TC11 %s', async (_name, activeSecondsAgo, idleSeconds) => {
    const { session, reports } = sessionWith(signedInSession, answering(200));

    await session.reportActivity(secondsAgo(activeSecondsAgo));

    expect(JSON.parse(String(reports[0]?.init?.body))).toMatchObject({ idleSeconds });
  });

  it.each([401, 404, 429, 500])(
    '#641 TC12 an answer of %i fails the report and keeps the person signed in',
    async (status) => {
      const { session, held } = sessionWith(signedInSession, answering(status));

      await expect(session.reportActivity(now)).rejects.toMatchObject({ code: 'provider-failed' });

      expect(held()).toEqual(signedInSession);
      expect(await session.accessToken()).toBe('access-current');
    },
  );

  it('#641 TC12 with no network the report fails and keeps the person signed in', async () => {
    const { session, held } = sessionWith(signedInSession, () =>
      Promise.reject(new TypeError('Network request failed')),
    );

    await expect(session.reportActivity(now)).rejects.toMatchObject({ code: 'unreachable' });

    expect(held()).toEqual(signedInSession);
  });

  it('#641 TC12 a report that is never answered holds up no request, and fails after the time limit', async () => {
    vi.useFakeTimers();
    const { session } = sessionWith(signedInSession, () => new Promise(() => undefined));

    const hung = expect(session.reportActivity(now)).rejects.toMatchObject({ code: 'unreachable' });
    expect(await session.accessToken()).toBe('access-current');
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);

    await hung;
  });

  it('#641 TC12 with nobody signed in nothing is sent', async () => {
    const { session, reports } = sessionWith(null, answering(200));

    await expect(session.reportActivity(now)).rejects.toMatchObject({ code: 'signed-out' });

    expect(reports).toHaveLength(0);
  });
});
