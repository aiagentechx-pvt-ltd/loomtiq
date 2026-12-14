import { useCallback, useEffect, useState } from 'react';
export interface CountablePlaceOption {
  value: string;
  label: string;
}

/** The places the user may count, loaded once when the open dialog opens. */
export function useCountablePlaces(loadPlaces: () => Promise<readonly CountablePlaceOption[]>) {
  const [places, setPlaces] = useState<
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'ready'; options: readonly CountablePlaceOption[] }
  >({ kind: 'loading' });

  const readPlaces = useCallback(() => {
    let isStale = false;
    setPlaces({ kind: 'loading' });
    loadPlaces().then(
      (options) => {
        if (!isStale) {
          setPlaces({ kind: 'ready', options });
        }
      },
      () => {
        if (!isStale) {
          setPlaces({ kind: 'failed' });
        }
      },
    );
    return () => {
      isStale = true;
    };
  }, [loadPlaces]);

  useEffect(() => {
    return readPlaces();
  }, [readPlaces]);

  return { places, retryPlaces: readPlaces };
}
