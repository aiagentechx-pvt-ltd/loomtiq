import { isBranchToday } from './is-branch-today';

const BRANCH_ZONE = 'Asia/Dhaka';

describe('on-site table In at', () => {
  // Dhaka is UTC+6, so its midnight of 19 Dec 2026 is 18:00 UTC on 18 Dec.
  const now = new Date('2026-12-18T18:30:00.000Z');

  it('#725 TC5 reads a gate-in after branch midnight as today', () => {
    expect(isBranchToday('2026-12-18T18:01:00.000Z', now, BRANCH_ZONE)).toBe(true);
  });

  it('#725 TC5 reads a gate-in just before branch midnight as an earlier day', () => {
    expect(isBranchToday('2026-12-18T17:59:00.000Z', now, BRANCH_ZONE)).toBe(false);
  });

  it('#725 TC5 reads a gate-in on the same UTC day but the previous branch day as earlier', () => {
    expect(isBranchToday('2026-12-18T02:00:00.000Z', now, BRANCH_ZONE)).toBe(false);
  });
});
