import type { GatePassRegisterRow } from '@loomtiq/contracts';
import type { StatusTagProps } from '@loomtiq/mobile-ui';
import { formatAtBranch } from '../clock/branch-format';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/** Whether two numbers are the same, however a label or a person wrote their letters. */
export const isSameText = (one: string, other: string): boolean =>
  one.trim().toUpperCase() === other.trim().toUpperCase();

/** The day of an instant at the branch, only to compare two of them. */
const branchDay = (instant: Date, timeZone: string | null | undefined) =>
  formatAtBranch(instant, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' });

/** Whether an instant falls on the branch's day of `now`. */
export function isTodayAtBranch(
  instant: string,
  now: Date,
  timeZone: string | null | undefined,
): boolean {
  return branchDay(new Date(instant), timeZone) === branchDay(now, timeZone);
}

/** The time of an instant at the branch, `HH:MM`. */
const branchTime = (instant: string, timeZone: string | null | undefined): string =>
  formatAtBranch(new Date(instant), timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

/** The day and time of an instant at the branch, `30/12, 09:42`. */
export const branchDateTime = (instant: string, timeZone: string | null | undefined): string =>
  formatAtBranch(new Date(instant), timeZone, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

/** How long a vehicle has waited since `since`. A device clock that is behind never gives less than nothing. */
function waitedTag(since: string, now: Date): StatusTagProps {
  const waited = Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / MS_PER_MINUTE));
  const hours = Math.floor(waited / MINUTES_PER_HOUR);
  const minutes = waited % MINUTES_PER_HOUR;
  return hours === 0
    ? { tone: 'amber', labelKey: 'floor.gate.tag.atGate', values: { minutes } }
    : { tone: 'amber', labelKey: 'floor.gate.tag.atGateHours', values: { hours, minutes } };
}

/** The state of a pass as its tag: a vehicle on site says how long it waits, one that left says when. */
export function passTag(
  { direction, state, gateInAt, gateOutAt }: GatePassRegisterRow,
  now: Date,
  timeZone: string | null | undefined,
): StatusTagProps {
  switch (state) {
    case 'issued':
      return {
        tone: 'blue',
        labelKey: direction === 'inbound' ? 'floor.gate.tag.issued' : 'floor.gate.tag.ready',
      };
    case 'on_site':
      // The contract gives every vehicle on site its gate-in.
      return waitedTag(gateInAt ?? now.toISOString(), now);
    case 'left':
      return {
        tone: 'teal',
        labelKey: 'floor.gate.tag.left',
        // The contract gives every vehicle that left its gate-out.
        values: { time: gateOutAt === null ? '' : branchTime(gateOutAt, timeZone) },
      };
    case 'cancelled':
      return { tone: 'neutral', labelKey: 'floor.gate.tag.cancelled' };
  }
}
