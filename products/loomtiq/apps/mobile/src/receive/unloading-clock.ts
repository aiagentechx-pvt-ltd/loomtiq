import type { Unloading } from '@loomtiq/contracts';

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

/**
 * The seconds worked: what the server had counted when the stretch began, plus the running stretch.
 * `runningSince` is the server's time and `nowMs` is the device's, so a wrong device clock moves the
 * reading by the same amount; a device that is behind never takes seconds away.
 */
export function workedSecondsAt(
  {
    state,
    workedSeconds,
    runningSince,
  }: Pick<Unloading, 'state' | 'workedSeconds' | 'runningSince'>,
  nowMs: number,
): number {
  if (state !== 'running' || runningSince === null) return workedSeconds;
  const stretchMs = Math.max(0, nowMs - Date.parse(runningSince));
  return workedSeconds + Math.floor(stretchMs / MS_PER_SECOND);
}

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** Seconds as `HH:MM:SS`, as the mockup's header writes the running time. */
export function clockText(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(seconds)}`;
}
