import { AuthError, AuthErrorCode, PermissionCatalogue, seal } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { executeWrite } from '@loomtiq/write';
import type { IdentityDirectory } from '../application/identity';
import { AccessService } from '../application/session';
import { findSession, findUser, lockSession } from '../infra/repository';
import { PRODUCT_KEY } from './product-key';

vi.mock('@loomtiq/write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/write')>()),
  executeWrite: vi.fn(),
}));
vi.mock('../infra/transaction', () => ({
  // The fourth argument is the work to do in the transaction.
  withAccessTransaction: (...call: [unknown, unknown, unknown, (tx: object) => unknown]) =>
    call[3]({}),
}));
vi.mock('../infra/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../infra/repository')>()),
  endSession: vi.fn(() => Promise.resolve(true)),
  forgetEndedTokens: vi.fn(),
  findSession: vi.fn(),
  findUser: vi.fn(),
  lockSession: vi.fn(),
}));

const webOrigin = 'http://127.0.0.1:4200';
const endSessionAddress = 'http://iam.test/end?id_token_hint=id-token';
const clearedCookie = expect.stringMatching(/^lq_session=;.*Max-Age=0/);
const sessionKey = Buffer.from('local-only-session-key-32-bytes!');
const at = new Date('2026-12-21T08:00:00.000Z');
const who = { sessionId: uuidv7(), tenantId: uuidv7(), userId: uuidv7() };
const cookie = seal(who, sessionKey);
const never = () => new Promise<never>(() => undefined);

describe('signing out while the sign-in server or the database fails', () => {
  let reports: string[] = [];
  let endSignIns: () => Promise<void>;
  let endSessionUrl: () => Promise<string>;

  function signOut() {
    return new AccessService({
      db: {} as unknown as AppDatabase,
      productKey: PRODUCT_KEY,
      runtime: {
        databaseUrl: '',
        issuer: 'http://iam.test',
        audience: 'api',
        clientId: 'loomtiq-web',
        redirectUri: `${webOrigin}/auth/callback`,
        postLogoutRedirectUri: `${webOrigin}/`,
        webOrigin,
        sessionKey,
        secureCookies: false,
        bootstrapOwner: false,
      },
      catalogue: new PermissionCatalogue(),
      resolver: { resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }) },
      verifier: { verifyAccessToken: never, verifyIdToken: never },
      oidc: { authorizationUrl: never, exchangeCode: never, refresh: never, endSessionUrl },
      businessToday: () => Promise.resolve('2026-12-21'),
      identity: { endSignIns } as unknown as IdentityDirectory,
      report: (message) => {
        reports.push(message);
      },
      now: () => at,
    }).signOut(cookie);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    reports = [];
    endSignIns = () => Promise.resolve();
    endSessionUrl = () => Promise.resolve(endSessionAddress);
    const session = {
      id: who.sessionId,
      tenantId: who.tenantId,
      userId: who.userId,
      refreshTokenSeal: seal('refresh-token', sessionKey),
      idTokenSeal: seal('id-token', sessionKey),
      accessExpiresAt: at,
      version: 1,
      createdAt: at,
      channel: 'web',
      keepSignedIn: false,
      lastActivityAt: at,
      lockedAt: null,
      endedAt: null,
      endedReason: null,
    };
    vi.mocked(findSession).mockResolvedValue(session);
    vi.mocked(lockSession).mockResolvedValue(session);
    vi.mocked(findUser).mockResolvedValue({ id: who.userId, employeeCode: 'E-1' } as never);
    vi.mocked(executeWrite).mockImplementation(async (_caller, command) => {
      await command.write({ tx: {}, stamp: { at }, actor: { label: 'E-1' } } as never);
      return { ['data']: null };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('#971 TC4 goes to the end-session address when the logout cannot be stored', async () => {
    vi.mocked(executeWrite).mockRejectedValue(new Error('lock timeout'));
    expect(await signOut()).toEqual({ url: endSessionAddress, cookies: [clearedCookie] });
    expect(reports).toEqual([
      `The sign-out of user ${who.userId} could not be stored, so the session and its refresh token may still be valid: lock timeout`,
    ]);
  });

  it('#971 TC4 tells the person when the end-session address cannot be built', async () => {
    endSessionUrl = () =>
      Promise.reject(new AuthError(AuthErrorCode.providerFailed, 'The provider is down.'));
    expect(await signOut()).toEqual({
      url: `${webOrigin}/?error=AUTH-009`,
      cookies: [clearedCookie],
    });
    expect(reports).toEqual([
      `The IAM session of user ${who.userId} could not be ended at sign-out: The provider is down.`,
    ]);
  });

  it('#971 TC4 finishes when ending the refresh token never answers', async () => {
    endSignIns = never;
    const out = signOut();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await out).toEqual({ url: endSessionAddress, cookies: [clearedCookie] });
    expect(reports).toEqual([
      `The refresh tokens of 1 session(s) of user ${who.userId} (signed-out) could not be ended at IAM: IAM did not answer within 3000 ms.`,
    ]);
  });

  it('#971 TC4 finishes when the end-session address never arrives', async () => {
    endSessionUrl = never;
    const out = signOut();
    await vi.advanceTimersByTimeAsync(3_000);
    expect((await out).url).toBe(`${webOrigin}/?error=AUTH-009`);
    expect(reports).toEqual([
      `The IAM session of user ${who.userId} could not be ended at sign-out: IAM did not answer within 3000 ms.`,
    ]);
  });

  it('#971 TC4 ignores an answer that fails after the limit', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    endSignIns = () =>
      new Promise((_resolve, reject) => {
        setTimeout(() => {
          reject(new Error('too late'));
        }, 5_000);
      });
    const out = signOut();
    await vi.advanceTimersByTimeAsync(3_000);
    await out;
    await vi.advanceTimersByTimeAsync(3_000);
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
  });
});
