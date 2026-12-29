import { readBranch } from '@loomtiq/org';
import { createDatabase, createPool } from '@loomtiq/db';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { branchClockAtBranch, businessDateAtBranch } from './business-date';

vi.mock('@loomtiq/org', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/org')>()),
  readBranch: vi.fn(),
}));

const read = vi.mocked(readBranch);

const BRANCH_ID = '0192f3a0-0000-7000-8000-0000000000a1';
const auth: VerifiedAuthContext = {
  tenantId: '0192f3a0-0000-7000-8000-000000000001',
  userId: '0192f3a0-0000-7000-8000-000000000002',
  assignment: { level: 'branch', branchId: BRANCH_ID },
};
const env = {
  // A pool connects only when used, and the mocked read never uses it.
  db: createDatabase(createPool('postgres://localhost:1/none', 1)),
  resolver: { resolve: () => Promise.reject(new Error('not used')) },
};
/** 18:30 UTC on 21 Nov is 00:30 on 22 Nov at UTC+6. */
const instant = new Date('2026-11-21T18:30:00Z');

type BranchRecord = Awaited<ReturnType<typeof readBranch>>;

function branchWithZone(timeZone: string | null): BranchRecord {
  const stamp = new Date('2026-01-01T00:00:00Z');
  return {
    id: BRANCH_ID,
    tenantId: auth.tenantId,
    companyId: '0192f3a0-0000-7000-8000-0000000000c1',
    code: 'BR-A',
    name: 'Branch A',
    active: true,
    address: null,
    latitude: null,
    longitude: null,
    timeZone,
    legalCompany: null,
    version: 1,
    createdAt: stamp,
    createdBy: auth.userId,
    updatedAt: stamp,
    updatedBy: auth.userId,
  };
}

describe('#383 the business date at a branch', () => {
  beforeEach(() => read.mockReset());

  it('#383 TC1 gives the local date for a branch at UTC+6 at 00:30 local', async () => {
    read.mockResolvedValue(branchWithZone('Asia/Dhaka'));
    const dateOf = businessDateAtBranch(
      env,
      () => auth,
      () => instant,
    );
    await expect(dateOf(BRANCH_ID)).resolves.toBe('2026-11-22');
    expect(read).toHaveBeenCalledWith({ ...env, auth }, BRANCH_ID);
  });

  it('#383 TC2 gives the UTC date for a branch with no time zone', async () => {
    read.mockResolvedValue(branchWithZone(null));
    const dateOf = businessDateAtBranch(
      env,
      () => auth,
      () => instant,
    );
    await expect(dateOf(BRANCH_ID)).resolves.toBe('2026-11-21');
  });

  it('#383 TC3 refuses, naming the branch, when no caller is signed in', async () => {
    const dateOf = businessDateAtBranch(
      env,
      () => null,
      () => instant,
    );
    await expect(dateOf(BRANCH_ID)).rejects.toThrow(BRANCH_ID);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('#2033 the clock of a branch', () => {
  beforeEach(() => read.mockReset());

  const clockAt = (at: string) =>
    branchClockAtBranch(
      env,
      () => auth,
      () => new Date(at),
    );

  it('#2033 TC1 gives the date and the time of a branch at UTC+6, also just after midnight', async () => {
    read.mockResolvedValue(branchWithZone('Asia/Dhaka'));

    await expect(clockAt('2026-12-26T21:30:00Z')(BRANCH_ID)).resolves.toEqual({
      date: '2026-12-27',
      time: '03:30',
    });
    await expect(clockAt('2026-12-26T18:05:00Z')(BRANCH_ID)).resolves.toEqual({
      date: '2026-12-27',
      time: '00:05',
    });
  });

  it('#2033 TC2 gives the UTC date and time for a branch with no time zone', async () => {
    read.mockResolvedValue(branchWithZone(null));

    await expect(clockAt('2026-12-26T21:30:00Z')(BRANCH_ID)).resolves.toEqual({
      date: '2026-12-26',
      time: '21:30',
    });
  });

  it('#2033 TC3 refuses, naming the branch, when no caller is signed in', async () => {
    const clockOf = branchClockAtBranch(env, () => null);

    await expect(clockOf(BRANCH_ID)).rejects.toThrow(BRANCH_ID);
    expect(read).not.toHaveBeenCalled();
  });
});
