import { useState } from 'react';
import { useLoaded } from '@loomtiq/ui/form';

/**
 * One read of figures, and a way to run it again. Wrap `load` in `useCallback`, as `useLoaded` asks.
 * It does not mount a card anew, as `useRetry` in `overview/loaded-card.tsx` does, so the button the person pressed keeps the focus.
 */
export function useMeasures<Measures>(load: () => Promise<Measures>) {
  const [retried, setRetried] = useState({ load, run: load });
  // New inputs, such as another period, bring a new `load`; a retry of the one before no longer counts.
  const isRetryOfThisRead = retried.load === load;
  const read = useLoaded(isRetryOfThisRead ? retried.run : load);
  const retry = () => {
    // `useLoaded` reads again when it gets a new function.
    setRetried({ load, run: () => load() });
  };
  return { read, retry };
}
