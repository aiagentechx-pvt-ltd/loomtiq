import { useCallback, useEffect, useState } from 'react';

export type ReadState<Value> =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; value: Value };

/** One read, made when `load` changes and again on `reload`. Keep `load` stable between renders. */
export function useRead<Value>(load: () => Promise<Value>) {
  const [state, setState] = useState<ReadState<Value>>({ kind: 'loading' });
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let isStale = false;
    setState({ kind: 'loading' });
    load().then(
      (value) => {
        if (!isStale) setState({ kind: 'ready', value });
      },
      () => {
        if (!isStale) setState({ kind: 'failed' });
      },
    );
    return () => {
      isStale = true;
    };
  }, [load, asked]);
  const reload = useCallback(() => setAsked((count) => count + 1), []);
  return { state, reload };
}
