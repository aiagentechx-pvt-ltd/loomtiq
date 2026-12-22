import { useCallback, useEffect, useState } from 'react';
import type { Printer } from '@loomtiq/contracts';
import type { LabellingApi } from './labelling-api';

export type PrintersRead =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; printers: Printer[] };

/** The printers, read when the screen opens and again on `read` (after a save, or Try again). */
export function usePrinters(api: Pick<LabellingApi, 'listPrinters'>) {
  const [state, setState] = useState<PrintersRead>({ kind: 'loading' });
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let isStale = false;
    setState({ kind: 'loading' });
    api.listPrinters().then(
      (printers) => {
        if (!isStale) {
          setState({ kind: 'ready', printers });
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
  }, [api, asked]);
  const read = useCallback(() => {
    setAsked((count) => count + 1);
  }, []);
  return { state, read };
}
