import type { SessionState, SessionView } from '@loomtiq/contracts';

/** The session values of the sign-in and session policy that a request reads. */
export interface SessionPolicy {
  idleMinutes: number;
  absoluteHours: number;
  warnSeconds: number;
  singleSessionPerChannel: boolean;
  keepSignedInAllowed: boolean;
}

/** What applies when IAM has no value: the same as the global defaults of the policy. */
export const defaultSessionPolicy: SessionPolicy = {
  idleMinutes: 5,
  absoluteHours: 12,
  warnSeconds: 60,
  singleSessionPerChannel: true,
  keepSignedInAllowed: true,
};

/** The part of a stored session that decides its state. */
export interface SessionClock {
  createdAt: Date;
  lastActivityAt: Date;
  lockedAt: Date | null;
  endedAt: Date | null;
  endedReason: string | null;
  keepSignedIn: boolean;
}

/** How time or another sign-in ended a session: what its next call is told. */
export type SessionEnd = 'replaced' | 'idle' | 'absolute';

/** Every reason a session is stored as ended with. */
export type StoredSessionEnd = SessionEnd | 'signed-out' | 'refresh-failed';

/**
 * Where a session stands at `now`. `lock` and `end` say what changed since it was stored, so the
 * caller writes the change (and its audit event) once.
 */
export type SessionAssessment =
  | { state: 'active' }
  | { state: 'locked'; lock: boolean }
  | { state: 'expired'; reason: SessionEnd; end: boolean };

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export function absoluteExpiry(
  session: Pick<SessionClock, 'createdAt'>,
  policy: SessionPolicy,
): Date {
  return new Date(session.createdAt.getTime() + policy.absoluteHours * HOUR);
}

function isEnd(value: string | null): value is SessionEnd {
  return value === 'replaced' || value === 'idle' || value === 'absolute';
}

/**
 * The session states, read from the clock and the policy and never from a timer:
 *
 * - a session that ended stays `expired`, with the reason it was given;
 * - the absolute lifetime ends a session in any state, a locked one included;
 * - idle past the limit locks a session signed in with "Keep me logged in", and ends any other;
 * - a locked session stays locked until the password unlocks it. A heartbeat does not.
 */
export function assessSession(
  session: SessionClock,
  policy: SessionPolicy,
  now: Date,
): SessionAssessment {
  if (session.endedAt !== null) {
    return {
      state: 'expired',
      reason: isEnd(session.endedReason) ? session.endedReason : 'idle',
      end: false,
    };
  }
  if (now.getTime() >= absoluteExpiry(session, policy).getTime()) {
    return { state: 'expired', reason: 'absolute', end: true };
  }
  if (session.lockedAt !== null) {
    return { state: 'locked', lock: false };
  }
  const idleFor = now.getTime() - session.lastActivityAt.getTime();
  if (idleFor >= policy.idleMinutes * MINUTE) {
    return session.keepSignedIn
      ? { state: 'locked', lock: true }
      : { state: 'expired', reason: 'idle', end: true };
  }
  return { state: 'active' };
}

/** `GET /auth/session` for a session in `state`. */
export function sessionView(
  session: Pick<SessionClock, 'createdAt' | 'keepSignedIn'>,
  policy: SessionPolicy,
  state: SessionState,
): SessionView {
  const idleLimitSeconds = policy.idleMinutes * 60;
  return {
    state,
    idleLimitSeconds,
    warnAtSeconds: Math.max(0, idleLimitSeconds - policy.warnSeconds),
    absoluteExpiresAt: absoluteExpiry(session, policy).toISOString(),
    keepSignedIn: session.keepSignedIn,
  };
}

/**
 * The user's sessions other than `keepSessionId` that are still signed in at `now`: active or
 * locked. A session time has already ended (idle or past its lifetime) is not counted, and is left
 * for its next call to record. The profile's count and the end of other sessions both read this.
 */
export function liveOtherSessions<T extends SessionClock & { id: string }>(
  sessions: readonly T[],
  keepSessionId: string | null,
  policy: SessionPolicy,
  now: Date,
): T[] {
  return sessions.filter(
    (session) =>
      session.id !== keepSessionId && assessSession(session, policy, now).state !== 'expired',
  );
}
