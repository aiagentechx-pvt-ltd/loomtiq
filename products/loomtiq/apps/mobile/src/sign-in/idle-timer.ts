const MILLISECONDS_PER_SECOND = 1000;
const MILLISECONDS_PER_MINUTE = 60 * MILLISECONDS_PER_SECOND;
const MILLISECONDS_PER_HOUR = 60 * MILLISECONDS_PER_MINUTE;
/** A warning never shows before half of the idle time is over, however early the policy asks for it. */
const LONGEST_WARNING_SHARE = 0.5;

/** How long a person may stay signed in on this device. */
export interface SessionLimits {
  idleMinutes: number;
  /** Counted from the sign-in, whatever the person does; left out where no policy is known. */
  absoluteHours?: number;
  warnSeconds: number;
}

/** Epoch milliseconds. */
export interface SessionTimes {
  signedInAt: number;
  touchedAt: number;
}

/** `idle`: nothing touched the device. `absolute`: the longest time for one sign-in is over. */
export type SignOutReason = 'idle' | 'absolute';

export type SessionCheck =
  | { kind: 'running'; nextCheckAt: number }
  | { kind: 'warning'; reason: SignOutReason; nextCheckAt: number }
  | { kind: 'over'; reason: SignOutReason };

interface SessionEnd {
  reason: SignOutReason;
  endsAt: number;
  warnsAt: number;
}

/** Whichever limit comes first. */
function nextEnd(limits: SessionLimits, times: SessionTimes): SessionEnd {
  const idleTime = limits.idleMinutes * MILLISECONDS_PER_MINUTE;
  const warningTime = limits.warnSeconds * MILLISECONDS_PER_SECOND;
  const idleEndsAt = times.touchedAt + idleTime;
  if (limits.absoluteHours !== undefined) {
    const endsAt = times.signedInAt + limits.absoluteHours * MILLISECONDS_PER_HOUR;
    if (endsAt <= idleEndsAt) {
      return { reason: 'absolute', endsAt, warnsAt: endsAt - warningTime };
    }
  }
  return {
    reason: 'idle',
    endsAt: idleEndsAt,
    warnsAt: idleEndsAt - Math.min(warningTime, idleTime * LONGEST_WARNING_SHARE),
  };
}

/** Whether the person may go on, has to be warned, or has to be signed out, and when to look again. */
export function checkSession(
  limits: SessionLimits,
  times: SessionTimes,
  now: number,
): SessionCheck {
  const { reason, endsAt, warnsAt } = nextEnd(limits, times);
  if (now >= endsAt) {
    return { kind: 'over', reason };
  }
  return now >= warnsAt
    ? { kind: 'warning', reason, nextCheckAt: endsAt }
    : { kind: 'running', nextCheckAt: warnsAt };
}
