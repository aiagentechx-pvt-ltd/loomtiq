import {
  absoluteExpiry,
  assessSession,
  defaultSessionPolicy,
  liveOtherSessions,
  sessionView,
  type SessionClock,
  type SessionPolicy,
} from '../domain/session-state';

const start = new Date('2026-11-23T08:00:00.000Z');
const minutes = (n: number): Date => new Date(start.getTime() + n * 60_000);

function session(over: Partial<SessionClock> = {}): SessionClock {
  return {
    createdAt: start,
    lastActivityAt: start,
    lockedAt: null,
    endedAt: null,
    endedReason: null,
    keepSignedIn: false,
    ...over,
  };
}

const policy: SessionPolicy = { ...defaultSessionPolicy };

describe('session states, with a fake clock', () => {
  it('is active before the idle limit and counts idle time from the last activity', () => {
    expect(assessSession(session(), policy, minutes(4.99))).toEqual({ state: 'active' });
    // A heartbeat at minute 4 moves the limit to minute 9.
    const beat = session({ lastActivityAt: minutes(4) });
    expect(assessSession(beat, policy, minutes(8.99))).toEqual({ state: 'active' });
    expect(assessSession(beat, policy, minutes(9))).toEqual({
      state: 'expired',
      reason: 'idle',
      end: true,
    });
  });

  it('ends a session without "Keep me logged in" at the idle limit', () => {
    expect(assessSession(session(), policy, minutes(5))).toEqual({
      state: 'expired',
      reason: 'idle',
      end: true,
    });
  });

  it('locks a "Keep me logged in" session at the idle limit, once', () => {
    const kept = session({ keepSignedIn: true });
    expect(assessSession(kept, policy, minutes(5))).toEqual({ state: 'locked', lock: true });
    const locked = session({ keepSignedIn: true, lockedAt: minutes(5) });
    expect(assessSession(locked, policy, minutes(6))).toEqual({ state: 'locked', lock: false });
  });

  it('keeps a locked session locked however long it is left, until the absolute lifetime', () => {
    const locked = session({ keepSignedIn: true, lockedAt: minutes(5) });
    expect(assessSession(locked, policy, minutes(11 * 60))).toEqual({
      state: 'locked',
      lock: false,
    });
  });

  it('expires a session in every state after the absolute lifetime', () => {
    const at = minutes(12 * 60);
    for (const over of [
      {},
      { keepSignedIn: true },
      { keepSignedIn: true, lockedAt: minutes(5) },
      { keepSignedIn: true, lastActivityAt: minutes(12 * 60 - 1) },
    ]) {
      expect(assessSession(session(over), policy, at)).toEqual({
        state: 'expired',
        reason: 'absolute',
        end: true,
      });
    }
    const busy = session({ keepSignedIn: true, lastActivityAt: minutes(12 * 60 - 1) });
    expect(assessSession(busy, policy, minutes(12 * 60 - 0.5))).toEqual({ state: 'active' });
  });

  it('follows the policy values', () => {
    const tight: SessionPolicy = { ...policy, idleMinutes: 1, absoluteHours: 1 };
    expect(assessSession(session(), tight, minutes(1)).state).toBe('expired');
    expect(assessSession(session({ lastActivityAt: minutes(59.5) }), tight, minutes(60))).toEqual({
      state: 'expired',
      reason: 'absolute',
      end: true,
    });
  });

  it('keeps the reason of a session that ended, and reports it as already ended', () => {
    const ended = session({ endedAt: minutes(2), endedReason: 'replaced' });
    expect(assessSession(ended, policy, minutes(3))).toEqual({
      state: 'expired',
      reason: 'replaced',
      end: false,
    });
  });

  it('builds the view: limits in seconds, the warning before the limit, the absolute instant', () => {
    expect(sessionView(session({ keepSignedIn: true }), policy, 'active')).toEqual({
      state: 'active',
      idleLimitSeconds: 300,
      warnAtSeconds: 240,
      absoluteExpiresAt: '2026-11-23T20:00:00.000Z',
      keepSignedIn: true,
    });
    expect(absoluteExpiry(session(), policy).toISOString()).toBe('2026-11-23T20:00:00.000Z');
    const wide = { ...policy, idleMinutes: 1, warnSeconds: 300 };
    expect(sessionView(session(), wide, 'locked').warnAtSeconds).toBe(0);
  });
});

describe('liveOtherSessions', () => {
  const one = (id: string, over: Partial<SessionClock> = {}) => ({ id, ...session(over) });

  it('counts the other active and locked sessions, never the one that asks', () => {
    const sessions = [
      one('mine'),
      one('active', { lastActivityAt: minutes(2) }),
      one('locked', { lockedAt: minutes(1), keepSignedIn: true }),
    ];
    expect(liveOtherSessions(sessions, 'mine', policy, minutes(3)).map((s) => s.id)).toEqual([
      'active',
      'locked',
    ]);
  });

  it('leaves out a session that already ended, idled out or passed its lifetime', () => {
    const sessions = [
      one('ended', { endedAt: minutes(1), endedReason: 'replaced' }),
      one('idle'),
      one('old', { keepSignedIn: true, lockedAt: minutes(10) }),
      one('fresh', { lastActivityAt: minutes(policy.absoluteHours * 60 - 1) }),
    ];
    const now = minutes(policy.absoluteHours * 60);
    // At the lifetime every session started at `start` ends, locked or not.
    expect(liveOtherSessions(sessions, null, policy, now)).toEqual([]);
    // Earlier, only the plain session has idled out.
    expect(liveOtherSessions(sessions, null, policy, minutes(6)).map((s) => s.id)).toEqual([
      'old',
      'fresh',
    ]);
  });

  it('counts every live session when the request has no browser session of its own', () => {
    const sessions = [one('a'), one('b')];
    expect(liveOtherSessions(sessions, null, policy, minutes(1))).toHaveLength(2);
  });
});
