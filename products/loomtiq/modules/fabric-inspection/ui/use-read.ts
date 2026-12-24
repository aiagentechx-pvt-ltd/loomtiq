import { useCallback, useState } from 'react';
import { useLoaded } from '@loomtiq/ui/form';

/** `useLoaded` with a `reload`. Keep `load` stable between renders. */
export function useRead<Value>(load: () => Promise<Value>) {
  const [attempt, setAttempt] = useState(0);
  const loadAttempt = useCallback(() => {
    void attempt; // a new attempt makes a new load, so useLoaded reads again
    return load();
  }, [load, attempt]);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return { state: useLoaded(loadAttempt), reload };
}
