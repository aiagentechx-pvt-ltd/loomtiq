import type { MessageKey } from '@loomtiq/i18n';

const AFTERNOON_HOUR = 12;
// An hour later than on the web home (`greetingKey` in platform/ui), as #1290 asks for the field app.
const EVENING_HOUR = 18;

/** The hour, 0 to 23, in `timeZone`; without one, on this device. */
function hourIn(now: Date, timeZone?: string): number {
  const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone });
  return Number(hour.format(now));
}

function hourAtBranchOrDevice(now: Date, timeZone?: string): number {
  try {
    return hourIn(now, timeZone);
  } catch (error) {
    // An old handheld may not know a newer zone name; its own clock must do, or the home cannot open.
    if (error instanceof RangeError) {
      return hourIn(now);
    }
    throw error;
  }
}

/** The greeting for the time of day at the branch, or on this device when `timeZone` is missing or unknown. */
export function greetingKey(now: Date, timeZone?: string): MessageKey {
  const hour = hourAtBranchOrDevice(now, timeZone);
  if (hour < AFTERNOON_HOUR) {
    return 'shell.home.greeting.morning';
  }
  return hour < EVENING_HOUR ? 'shell.home.greeting.afternoon' : 'shell.home.greeting.evening';
}
