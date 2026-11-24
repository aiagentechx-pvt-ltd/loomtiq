import { decideBranchAccess } from '../domain/branch-access';

const branch = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e31';
const earlier = new Date('2026-11-18T05:00:00Z');
const later = new Date('2026-11-18T06:00:00Z');

describe('decideBranchAccess', () => {
  it('is never-assigned for a user who has worked in no branch and asked for none', () => {
    expect(decideBranchAccess({ lastBranchId: null, lastBranchAt: null, newest: null })).toEqual({
      state: 'never-assigned',
      showsRequest: false,
      lostBranchId: null,
    });
  });

  it('is withdrawn, naming the branch, when the user worked in one and has not asked since', () => {
    expect(
      decideBranchAccess({ lastBranchId: branch, lastBranchAt: earlier, newest: null }),
    ).toEqual({
      state: 'withdrawn',
      showsRequest: false,
      lostBranchId: branch,
    });
  });

  it.each(['waiting', 'declined', 'approved'] as const)(
    'follows a %s request sent after the last move into a branch',
    (status) => {
      expect(
        decideBranchAccess({
          lastBranchId: branch,
          lastBranchAt: earlier,
          newest: { status, sentAt: later, branchListed: false },
        }),
      ).toEqual({ state: status, showsRequest: true, lostBranchId: null });
    },
  );

  it('follows a request from a user who never had a branch', () => {
    expect(
      decideBranchAccess({
        lastBranchId: null,
        lastBranchAt: null,
        newest: { status: 'declined', sentAt: earlier, branchListed: false },
      }).state,
    ).toBe('declined');
  });

  it('ignores a request settled by a later move into a branch, so losing that branch is withdrawn', () => {
    expect(
      decideBranchAccess({
        lastBranchId: branch,
        lastBranchAt: later,
        newest: { status: 'approved', sentAt: earlier, branchListed: false },
      }),
    ).toEqual({ state: 'withdrawn', showsRequest: false, lostBranchId: branch });
  });

  it('stays approved after the user moves into the assigned branch, while it is still theirs', () => {
    expect(
      decideBranchAccess({
        lastBranchId: branch,
        lastBranchAt: later,
        newest: { status: 'approved', sentAt: earlier, branchListed: true },
      }),
    ).toEqual({ state: 'approved', showsRequest: true, lostBranchId: null });
  });

  it('keeps showing a waiting request after a later move into a branch, so it can still be followed', () => {
    expect(
      decideBranchAccess({
        lastBranchId: branch,
        lastBranchAt: later,
        newest: { status: 'waiting', sentAt: earlier, branchListed: false },
      }),
    ).toEqual({ state: 'waiting', showsRequest: true, lostBranchId: null });
  });
});
