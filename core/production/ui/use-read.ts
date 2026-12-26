import { useCallback, useState } from 'react';
import { useLoaded } from '@loomtiq/ui/form';

/** `useLoaded` with a way to read again. Keep `load` the same between renders. */
export function useRead<Loaded>(load: () => Promise<Loaded>) {
  const [attempt, setAttempt] = useState(0);
  const loadAttempt = useCallback(() => {
    // A new attempt makes a new function, so `useLoaded` reads again.
    void attempt;
    return load();
  }, [load, attempt]);
  return {
    state: useLoaded(loadAttempt),
    readAgain: () => {
      setAttempt((count) => count + 1);
    },
  };
}
