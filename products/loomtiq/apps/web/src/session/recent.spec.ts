import { beforeEach, describe, expect, it } from 'vitest';
import { clearRecent, readRecent, recordRecent, RECENT_LIMIT } from './recent';

const user = 't1:u1';
const screen = (path: string) => ({ path, link: 'users', label: null, branchId: null });
const at = (iso: string) => new Date(iso);

beforeEach(() => {
  window.localStorage.clear();
});

describe('recent items', () => {
  it('reads nothing before anything is opened', () => {
    expect(readRecent(user)).toEqual([]);
  });

  it('puts the newest first', () => {
    recordRecent(user, screen('/a'), at('2026-11-24T04:00:00Z'));
    recordRecent(user, screen('/b'), at('2026-11-24T04:01:00Z'));
    expect(readRecent(user).map((item) => item.path)).toEqual(['/b', '/a']);
  });

  it('keeps one item per path and moves it to the top when opened again', () => {
    recordRecent(user, screen('/a'), at('2026-11-24T04:00:00Z'));
    recordRecent(user, screen('/b'), at('2026-11-24T04:01:00Z'));
    recordRecent(user, screen('/a'), at('2026-11-24T04:05:00Z'));
    expect(readRecent(user)).toEqual([
      { ...screen('/a'), at: '2026-11-24T04:05:00.000Z' },
      { ...screen('/b'), at: '2026-11-24T04:01:00.000Z' },
    ]);
  });

  it('records the same path at most once a minute', () => {
    recordRecent(user, screen('/a'), at('2026-11-24T04:00:00Z'));
    recordRecent(user, screen('/b'), at('2026-11-24T04:00:10Z'));
    recordRecent(user, screen('/a'), at('2026-11-24T04:00:59Z'));
    expect(readRecent(user).map((item) => item.path)).toEqual(['/b', '/a']);
    recordRecent(user, screen('/a'), at('2026-11-24T04:01:00Z'));
    expect(readRecent(user).map((item) => item.path)).toEqual(['/a', '/b']);
  });

  it('keeps at most 20', () => {
    for (let index = 0; index < RECENT_LIMIT + 5; index += 1) {
      recordRecent(user, screen(`/s${index}`), new Date(Date.UTC(2026, 10, 24, 4, index)));
    }
    const items = readRecent(user);
    expect(items).toHaveLength(RECENT_LIMIT);
    expect(items[0]?.path).toBe('/s24');
    expect(items.at(-1)?.path).toBe('/s5');
  });

  it('never shows another user on the same browser, or the same user of another tenant', () => {
    recordRecent(user, screen('/a'));
    expect(readRecent('t1:u2')).toEqual([]);
    expect(readRecent('t2:u1')).toEqual([]);
  });

  it('is cleared for everyone at sign-out, and leaves other keys alone', () => {
    recordRecent(user, screen('/a'));
    recordRecent('t1:u2', screen('/b'));
    window.localStorage.setItem('loomtiq.layout', 'kept');
    clearRecent();
    expect(readRecent(user)).toEqual([]);
    expect(readRecent('t1:u2')).toEqual([]);
    expect(window.localStorage.getItem('loomtiq.layout')).toBe('kept');
  });

  it('drops what it cannot read', () => {
    window.localStorage.setItem(`loomtiq.recent.${user}`, '{not json');
    expect(readRecent(user)).toEqual([]);
    window.localStorage.setItem(
      `loomtiq.recent.${user}`,
      JSON.stringify([{ path: '/a' }, { ...screen('/b'), at: '2026-11-24T04:00:00.000Z' }, 7]),
    );
    expect(readRecent(user).map((item) => item.path)).toEqual(['/b']);
  });

  it('works without storage', () => {
    expect(readRecent(user, null)).toEqual([]);
    recordRecent(user, screen('/a'), new Date(), null);
    clearRecent(null);
  });
});
