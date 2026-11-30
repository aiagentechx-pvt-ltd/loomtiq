import { useEffect, useState } from 'react';

type LoadedState<Value> =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; value: Value };

/** Runs `load` once per identity. Wrap `load` in `useCallback` so it only changes with its inputs. */
export function useLoaded<Value>(load: () => Promise<Value>): LoadedState<Value> {
  const [state, setState] = useState<LoadedState<Value>>({ kind: 'loading' });

  useEffect(() => {
    let isStale = false;
    setState({ kind: 'loading' });
    load().then(
      (value) => {
        if (!isStale) {
          setState({ kind: 'ready', value });
        }
      },
      () => {
        if (!isStale) {
          setState({ kind: 'failed' });
        }
      },
    );
    return () => {
      isStale = true;
    };
  }, [load]);

  return state;
}
