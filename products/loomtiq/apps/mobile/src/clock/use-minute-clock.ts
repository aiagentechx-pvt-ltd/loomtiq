import { useEffect, useState } from 'react';

const MINUTE_MS = 60_000;

/** The time of day on this device, 24-hour, for the status strip. */
export function useMinuteClock(): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let ticker: ReturnType<typeof setInterval> | undefined;
    // The first tick waits for the next minute boundary, so the strip changes with the clock on the wall.
    const alignment = setTimeout(
      () => {
        setNow(new Date());
        ticker = setInterval(() => setNow(new Date()), MINUTE_MS);
      },
      MINUTE_MS - (Date.now() % MINUTE_MS),
    );
    return () => {
      clearTimeout(alignment);
      clearInterval(ticker);
    };
  }, []);
  return now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}
