import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Reads something when the page opens, and again on `refresh`. `value` is null until the first
 * answer. When the first read fails it is `fallback`; when a later one fails, the last answer stays.
 * `read` and `fallback` must be the same on each render.
 */
export function useLatestRead<T>(read: () => Promise<T>, fallback: T) {
  const [value, setValue] = useState<T | null>(null);
  /** Counts the reads, so an answer that comes after a newer read is dropped. */
  const reads = useRef(0);

  const refresh = useCallback(() => {
    reads.current += 1;
    const thisRead = reads.current;
    read().then(
      (answer) => {
        if (reads.current === thisRead) setValue(() => answer);
      },
      () => {
        if (reads.current === thisRead) setValue((known) => known ?? fallback);
      },
    );
  }, [read, fallback]);

  useEffect(refresh, [refresh]);

  return { value, refresh };
}
