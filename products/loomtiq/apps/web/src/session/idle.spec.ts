import {
  beatEveryMs,
  idlePhase,
  nextCheckInMs,
  outcomeOf,
  readSessionView,
  secondsLeft,
  type IdleClock,
} from './idle';

const clock = (overrides: Partial<IdleClock> = {}): IdleClock => ({
  lastBeat: 1_000_000,
  warnAtSeconds: 240,
  idleLimitSeconds: 300,
  absoluteExpiresAt: 1_000_000 + 12 * 3_600_000,
  ...overrides,
});

describe('idle phase', () => {
  it('is active until the warning time, warns until the limit, then is over', () => {
    const c = clock();
    expect(idlePhase(c, c.lastBeat)).toBe('active');
    expect(idlePhase(c, c.lastBeat + 239_999)).toBe('active');
    expect(idlePhase(c, c.lastBeat + 240_000)).toBe('warn');
    expect(idlePhase(c, c.lastBeat + 299_999)).toBe('warn');
    expect(idlePhase(c, c.lastBeat + 300_000)).toBe('over');
  });

  it('is over at the absolute end, whatever the idle time', () => {
    const c = clock({ absoluteExpiresAt: 1_000_000 + 10_000 });
    expect(idlePhase(c, c.lastBeat + 10_000)).toBe('over');
  });

  it('warns at once when warnAtSeconds is 0', () => {
    const c = clock({ warnAtSeconds: 0 });
    expect(idlePhase(c, c.lastBeat)).toBe('warn');
  });

  it('counts the seconds left to the limit, never below 0', () => {
    const c = clock();
    expect(secondsLeft(c, c.lastBeat + 255_000)).toBe(45);
    expect(secondsLeft(c, c.lastBeat + 299_100)).toBe(1);
    expect(secondsLeft(c, c.lastBeat + 400_000)).toBe(0);
  });

  it('counts down to the absolute end when that comes first', () => {
    const c = clock({ absoluteExpiresAt: 1_000_000 + 250_000 });
    expect(secondsLeft(c, c.lastBeat + 245_000)).toBe(5);
  });

  it('waits until the next phase change', () => {
    const c = clock();
    expect(nextCheckInMs(c, c.lastBeat)).toBe(240_000);
    expect(nextCheckInMs(c, c.lastBeat + 250_000)).toBe(50_000);
    expect(nextCheckInMs(clock({ absoluteExpiresAt: 1_000_000 + 5_000 }), c.lastBeat)).toBe(5_000);
    expect(nextCheckInMs(c, c.lastBeat + 301_000)).toBe(0);
  });
});

describe('heartbeat interval', () => {
  it('beats at most every 30 seconds, and well inside a short warning time', () => {
    expect(beatEveryMs(240)).toBe(30_000);
    expect(beatEveryMs(20)).toBe(10_000);
    expect(beatEveryMs(0)).toBe(5_000);
  });
});

describe('session view', () => {
  const view = {
    state: 'active',
    idleLimitSeconds: 300,
    warnAtSeconds: 240,
    absoluteExpiresAt: '2026-11-23T22:00:00.000Z',
    keepSignedIn: true,
  };

  it('reads the view inside data', () => {
    expect(readSessionView({ data: view })).toEqual(view);
  });

  it('refuses a body that is not the contract', () => {
    expect(readSessionView({ data: { ...view, state: 'paused' } })).toBeNull();
    expect(readSessionView({ data: { ...view, idleLimitSeconds: '300' } })).toBeNull();
    expect(readSessionView({ data: { ...view, absoluteExpiresAt: 'soon' } })).toBeNull();
    expect(readSessionView(view)).toBeNull();
    expect(readSessionView(null)).toBeNull();
  });
});

describe('failure outcome', () => {
  it('maps the session codes to where the user goes', () => {
    expect(outcomeOf('AUTH-011')).toBe('locked');
    expect(outcomeOf('AUTH-012')).toBe('elsewhere');
    expect(outcomeOf('AUTH-007')).toBe('timed-out');
    expect(outcomeOf('AUTH-001')).toBe('signed-out');
    expect(outcomeOf(null)).toBe('signed-out');
  });
});
