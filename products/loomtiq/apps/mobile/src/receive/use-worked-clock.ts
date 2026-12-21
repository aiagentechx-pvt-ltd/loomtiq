import { useEffect, useState } from 'react';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import { clockText, workedSecondsAt } from './unloading-clock';

const MS_PER_SECOND = 1000;

/**
 * The seconds worked as `HH:MM:SS`. A running unloading is read again at once when it starts running
 * (a resume does not wait for a tick) and then on each whole second of the stretch, counted from
 * `runningSince`. Each tick is timed from the clock, so the delays of the timers never add up.
 */
export function useWorkedClock({ unloading }: GoodsReceiptDetail): string {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { state, runningSince } = unloading;
  useEffect(() => {
    if (state !== 'running' || runningSince === null) return undefined;
    const beganMs = Date.parse(runningSince);
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      const intoSecond = (((now - beganMs) % MS_PER_SECOND) + MS_PER_SECOND) % MS_PER_SECOND;
      timer = setTimeout(tick, MS_PER_SECOND - intoSecond);
    };
    tick();
    return () => clearTimeout(timer);
  }, [state, runningSince]);
  return clockText(workedSecondsAt(unloading, nowMs));
}
