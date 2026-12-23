import { useEffect, useState } from 'react';
import type { DispatchSheet } from '@loomtiq/contracts';
import type { ShippingApi } from './shipping-api';

/** How long a dispatch stays selected before its sheet is read. */
const SELECTION_SETTLES_MS = 300;

export type DispatchSheetApi = Pick<ShippingApi, 'dispatch'>;

type SheetState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; sheet: DispatchSheet };

/**
 * The sheet of the selected dispatch. Focus and typing in the search box move the selection too, so
 * the read waits until it rests: passing over ten rows reads one sheet, not ten.
 */
export function useSettledSheet(api: DispatchSheetApi, dispatchId: string) {
  const [state, setState] = useState<SheetState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isStale = false;
    setState({ kind: 'loading' });
    const show = (next: SheetState) => {
      if (!isStale) {
        setState(next);
      }
    };
    const timer = setTimeout(() => {
      api.dispatch(dispatchId).then(
        (sheet) => show(sheet === null ? { kind: 'failed' } : { kind: 'ready', sheet }),
        () => show({ kind: 'failed' }),
      );
    }, SELECTION_SETTLES_MS);
    return () => {
      isStale = true;
      clearTimeout(timer);
    };
  }, [api, dispatchId, attempt]);

  return { state, retry: () => setAttempt((count) => count + 1) };
}
