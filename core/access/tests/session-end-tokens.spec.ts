import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { executeWrite } from '@loomtiq/write';
import type { EndSignInsRequest, IdentityDirectory } from '../application/identity';
import { recordExpiry, recordLogout } from '../application/session-lifecycle';
import {
  forgetEndedTokens,
  endSession,
  lockSession,
  type SessionRecord,
} from '../infra/repository';

vi.mock('@loomtiq/write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/write')>()),
  executeWrite: vi.fn(),
}));
vi.mock('../infra/transaction', () => ({
  // The fourth argument is the work to do in the transaction.
  withAccessTransaction: (...call: [unknown, unknown, unknown, () => unknown]) => call[3](),
}));
vi.mock('../infra/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../infra/repository')>()),
  forgetEndedTokens: vi.fn(),
  endSession: vi.fn(),
  lockSession: vi.fn(),
}));

const at = new Date('2026-12-21T08:00:00.000Z');
const who = { tenantId: uuidv7(), userId: uuidv7(), loginId: 'E-1' };

/** A stored session. The seal is the token itself here: the sealing is the service's own. */
function sessionHolding(refreshToken: string): SessionRecord {
  return {
    id: uuidv7(),
    tenantId: who.tenantId,
    userId: who.userId,
    refreshTokenSeal: refreshToken,
    idTokenSeal: 'id-token',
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
}

describe('the refresh token of a session that ends', () => {
  let steps: string[] = [];
  let ended: EndSignInsRequest[] = [];
  let reports: string[] = [];
  let iamIsDown = false;

  const deps = {
    db: {} as unknown as AppDatabase,
    catalogue: new PermissionCatalogue(),
    resolver: { resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }) },
    now: () => at,
    identity: {
      endSignIns: (input: EndSignInsRequest) => {
        steps.push('end at IAM');
        if (iamIsDown) {
          return Promise.reject(new Error('IAM is down'));
        }
        ended.push(input);
        return Promise.resolve();
      },
    } as unknown as IdentityDirectory,
    refreshTokenOf: (session: SessionRecord) => session.refreshTokenSeal || null,
    report: (message: string) => {
      reports.push(message);
    },
  };

  beforeEach(() => {
    steps = [];
    ended = [];
    reports = [];
    iamIsDown = false;
    vi.mocked(executeWrite).mockImplementation(async (_caller, command) => {
      await command.write({ tx: deps.db, stamp: { at }, actor: { label: 'E-1' } } as never);
      steps.push('commit');
      return { ['data']: null };
    });
    vi.mocked(forgetEndedTokens).mockReset();
    vi.mocked(endSession).mockResolvedValue(true);
  });

  it('#971 TC1 is ended at IAM after the sign-out is stored', async () => {
    const session = sessionHolding('token');
    vi.mocked(lockSession).mockResolvedValue(session);
    await recordLogout(deps, who, session);
    expect(steps).toEqual(['commit', 'end at IAM']);
    expect(ended).toEqual([
      { organizationId: who.tenantId, userId: who.userId, refreshTokens: ['token'] },
    ]);
  });

  it.each(['idle', 'absolute'] as const)(
    '#971 TC2 is ended at IAM after an end for the reason %s is stored',
    async (reason) => {
      const session = sessionHolding('token');
      vi.mocked(lockSession).mockResolvedValue(session);
      expect(await recordExpiry(deps, who, session, reason)).toBe(true);
      expect(steps).toEqual(['commit', 'end at IAM']);
      expect(ended.map((request) => request.refreshTokens)).toEqual([['token']]);
    },
  );

  it('#971 TC2 is left to the request that recorded the expiry first', async () => {
    vi.mocked(lockSession).mockResolvedValue({ ...sessionHolding(''), endedAt: at });
    vi.mocked(endSession).mockResolvedValue(false);
    expect(await recordExpiry(deps, who, sessionHolding('token'), 'idle')).toBe(false);
    expect(steps).toEqual([]);
  });

  it('#971 TC3 is read from the locked row, so a refresh that just finished is seen', async () => {
    const readBefore = sessionHolding('old');
    vi.mocked(lockSession).mockResolvedValue({ ...readBefore, refreshTokenSeal: 'rotated' });
    await recordLogout(deps, who, readBefore);
    await recordExpiry(deps, who, readBefore, 'idle');
    expect(ended.map((request) => request.refreshTokens)).toEqual([['rotated'], ['rotated']]);
  });

  it('#971 TC4 that IAM cannot end is reported without the token, and the session still ends', async () => {
    iamIsDown = true;
    const session = sessionHolding('secret-token');
    vi.mocked(lockSession).mockResolvedValue(session);
    await recordLogout(deps, who, session);
    expect(await recordExpiry(deps, who, session, 'absolute')).toBe(true);
    expect(reports).toEqual([
      `The refresh tokens of 1 session(s) of user ${who.userId} (signed-out) could not be ended at IAM: IAM is down`,
      `The refresh tokens of 1 session(s) of user ${who.userId} (absolute) could not be ended at IAM: IAM is down`,
    ]);
  });

  it('#971 TC4 is kept when the sign-out could not be stored', async () => {
    const session = sessionHolding('token');
    vi.mocked(lockSession).mockResolvedValue(session);
    vi.mocked(executeWrite).mockImplementation(async (_caller, command) => {
      await command.write({ tx: deps.db, stamp: { at }, actor: { label: 'E-1' } } as never);
      throw new Error('the database is down');
    });
    await expect(recordLogout(deps, who, session)).rejects.toThrow('the database is down');
    expect(steps).toEqual([]);
  });

  it('#971 TC4 is asked for once when two sign-outs of one session run together', async () => {
    vi.mocked(lockSession).mockResolvedValue(null);
    await recordLogout(deps, who, sessionHolding('token'));
    expect(steps).toEqual([]);
    expect(forgetEndedTokens).not.toHaveBeenCalled();
  });
});
