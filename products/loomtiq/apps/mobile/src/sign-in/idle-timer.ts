const MILLISECONDS_PER_MINUTE = 60_000;

/** The instant the person is signed out when nothing touches the screen after `touchedAt`. */
export function idleDeadline(touchedAt: number, idleMinutes: number): number {
  return touchedAt + idleMinutes * MILLISECONDS_PER_MINUTE;
}

/** True once `now` has reached the deadline. Used on a timer tick and when the app returns from the background. */
export function isIdleDue(deadline: number, now: number): boolean {
  return now >= deadline;
}

/** How long to wait before the deadline is worth checking again; never negative. */
export function millisecondsUntilDue(deadline: number, now: number): number {
  return Math.max(0, deadline - now);
}
