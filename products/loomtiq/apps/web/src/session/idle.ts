/**
 * Idle timing for the session. The server's idle clock moves only on
 * `POST /auth/session/activity`, so every time here counts from the last heartbeat it accepted.
 * Pure functions, so the schedule is tested without timers.
 */

export interface IdleClock {
  /** When the server last accepted a heartbeat (or the sign-in), ms since the epoch. */
  lastBeat: number;
  warnAtSeconds: number;
  idleLimitSeconds: number;
  /** The session ends at this instant in any state, ms since the epoch. */
  absoluteExpiresAt: number;
}

export type IdlePhase = 'active' | 'warn' | 'over';

/** Where a failed session call sends the user. */
export type SessionOutcome = 'locked' | 'elsewhere' | 'timed-out' | 'signed-out';

/** `GET /auth/session` inside `{ data }`. Checked by hand: the entry chunk does not load zod. */
export interface SessionView {
  state: 'active' | 'locked' | 'expired';
  idleLimitSeconds: number;
  warnAtSeconds: number;
  absoluteExpiresAt: string;
  keepSignedIn: boolean;
}

function limitAt(clock: IdleClock): number {
  return Math.min(clock.lastBeat + clock.idleLimitSeconds * 1000, clock.absoluteExpiresAt);
}

export function idlePhase(clock: IdleClock, now: number): IdlePhase {
  if (now >= limitAt(clock)) {
    return 'over';
  }
  return now >= clock.lastBeat + clock.warnAtSeconds * 1000 ? 'warn' : 'active';
}

/** Whole seconds until the session locks or ends, rounded up. */
export function secondsLeft(clock: IdleClock, now: number): number {
  return Math.max(Math.ceil((limitAt(clock) - now) / 1000), 0);
}

/** How long until the phase can next change. */
export function nextCheckInMs(clock: IdleClock, now: number): number {
  const warnAt = clock.lastBeat + clock.warnAtSeconds * 1000;
  const next = now < warnAt ? Math.min(warnAt, limitAt(clock)) : limitAt(clock);
  return Math.max(next - now, 0);
}

/** At most every 30 seconds, and at most half the warning time, so a beat lands before it. */
export function beatEveryMs(warnAtSeconds: number): number {
  return Math.max(Math.min(30, Math.floor(warnAtSeconds / 2)), 5) * 1000;
}

export function readSessionView(body: unknown): SessionView | null {
  if (typeof body !== 'object' || body === null || !('data' in body)) {
    return null;
  }
  const view = (body as { data: unknown }).data;
  if (typeof view !== 'object' || view === null) {
    return null;
  }
  const v = view as Record<string, unknown>;
  const whole = (value: unknown, min: number) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min;
  if (
    (v.state !== 'active' && v.state !== 'locked' && v.state !== 'expired') ||
    !whole(v.idleLimitSeconds, 1) ||
    !whole(v.warnAtSeconds, 0) ||
    typeof v.absoluteExpiresAt !== 'string' ||
    Number.isNaN(Date.parse(v.absoluteExpiresAt)) ||
    typeof v.keepSignedIn !== 'boolean'
  ) {
    return null;
  }
  return {
    state: v.state,
    idleLimitSeconds: v.idleLimitSeconds as number,
    warnAtSeconds: v.warnAtSeconds as number,
    absoluteExpiresAt: v.absoluteExpiresAt,
    keepSignedIn: v.keepSignedIn,
  };
}

/** `AUTH-011` locked, `AUTH-012` replaced by a newer sign-in, `AUTH-007` ended. */
export function outcomeOf(code: string | null): SessionOutcome {
  switch (code) {
    case 'AUTH-011':
      return 'locked';
    case 'AUTH-012':
      return 'elsewhere';
    case 'AUTH-007':
      return 'timed-out';
    default:
      return 'signed-out';
  }
}
