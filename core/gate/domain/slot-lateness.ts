/** The date and the local time at a branch now, as the host works them out. */
export interface BranchClock {
  /** `YYYY-MM-DD` */
  readonly date: string;
  /** `HH:MM` on a 24-hour clock. */
  readonly time: string;
}

const MINUTES_PER_HOUR = 60;

function minutesSinceMidnight(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours ?? 0) * MINUTES_PER_HOUR + (minutes ?? 0);
}

/**
 * Whether a booked slot has started without its vehicle, and since how many minutes. The minutes are
 * null for a slot of an earlier date. Without a clock nothing is late.
 */
export function slotLateness(
  slot: { slotDate: string; startTime: string },
  clock: BranchClock | null,
): { late: boolean; lateMinutes: number | null } {
  if (clock === null || slot.slotDate > clock.date) {
    return { late: false, lateMinutes: null };
  }
  if (slot.slotDate < clock.date) {
    return { late: true, lateMinutes: null };
  }
  const sinceStart = minutesSinceMidnight(clock.time) - minutesSinceMidnight(slot.startTime);
  return sinceStart < 0
    ? { late: false, lateMinutes: null }
    : { late: true, lateMinutes: sinceStart };
}
