import type { useMessages } from '../provider/use-ui';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** A duration in words, "42 min" or "1 h 10 min", rounded down to the whole minute. */
export function durationText(t: ReturnType<typeof useMessages>, totalSeconds: number): string {
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  return hours === 0
    ? t('form.duration.minutes', { minutes })
    : t('form.duration.hoursMinutes', { hours, minutes });
}
