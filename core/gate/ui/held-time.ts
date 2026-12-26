import type { useMessages } from '@loomtiq/ui/shell';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** "42 min" or "1 h 10 min", from the seconds the server counted. */
export function heldTimeText(t: ReturnType<typeof useMessages>, heldSeconds: number): string {
  const wholeMinutes = Math.floor(heldSeconds / SECONDS_PER_MINUTE);
  const hours = Math.floor(wholeMinutes / MINUTES_PER_HOUR);
  const minutes = wholeMinutes % MINUTES_PER_HOUR;
  return hours === 0
    ? t('gate.stop.minutes', { minutes })
    : t('gate.stop.hoursMinutes', { hours, minutes });
}
