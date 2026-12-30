import type { MessageKey } from '@loomtiq/i18n';
import { formatAtBranch } from '../clock/branch-format';

const AFTERNOON_HOUR = 12;
// The same hours as the web home (`greetingKey` in platform/ui).
const EVENING_HOUR = 17;

/** The greeting for the time of day at the branch, or on this device when `timeZone` is missing or unknown. */
export function greetingKey(now: Date, timeZone?: string): MessageKey {
  const hour = Number(formatAtBranch(now, timeZone, { hour: '2-digit', hourCycle: 'h23' }));
  if (hour < AFTERNOON_HOUR) {
    return 'shell.home.greeting.morning';
  }
  return hour < EVENING_HOUR ? 'shell.home.greeting.afternoon' : 'shell.home.greeting.evening';
}
