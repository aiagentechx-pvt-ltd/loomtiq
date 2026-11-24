import { REFRESH_LEAD_MS, refreshDelay, scopeKey, type MenuResponse } from './menu';

describe('session menu', () => {
  it('uses the two-minute refresh lead', () => {
    expect(REFRESH_LEAD_MS).toBe(120_000);
    const now = Date.parse('2026-10-26T12:00:00.000Z');
    expect(refreshDelay(new Date(now + REFRESH_LEAD_MS + 5_000).toISOString(), now)).toBe(5_000);
    expect(refreshDelay(new Date(now).toISOString(), now)).toBe(0);
    expect(refreshDelay(null, now)).toBeNull();
  });

  it('keys scope by assignment and branch', () => {
    const menu = {
      assignment: { level: 'branch', branchId: 'branch-a' },
      activeBranchId: 'branch-a',
    } as MenuResponse;
    expect(scopeKey(menu)).toBe('branch:branch-a');
    expect(scopeKey({ ...menu, assignment: { level: 'corporate' }, activeBranchId: null })).toBe(
      'corporate:none',
    );
  });
});
