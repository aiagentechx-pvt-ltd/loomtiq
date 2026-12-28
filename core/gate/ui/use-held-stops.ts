import { useCallback, useEffect, useRef, useState } from 'react';
import { inventoryReadLimits, type GateStops } from '@loomtiq/contracts';
import type { GateApi } from './gate-api';
import { useRefreshWhileVisible } from './use-refresh-while-visible';

export type HeldStopsState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; held: GateStops };

/**
 * The vehicles held at the gate, newest first. `refresh` keeps the list in view until the new
 * one arrives, and keeps it when the read fails; `retry` starts over. Nothing is asked for while `isEnabled` is false.
 */
export function useHeldStops(api: GateApi, isEnabled: boolean) {
  const [state, setState] = useState<HeldStopsState>({ kind: 'loading' });
  /** Counts the reads, so an answer that comes after a newer read is dropped. */
  const reads = useRef(0);

  const reload = useCallback(async () => {
    if (!isEnabled) return;
    reads.current += 1;
    const thisRead = reads.current;
    try {
      const held = await api.stops({ status: 'held', pageSize: inventoryReadLimits.pageSizeMax });
      if (reads.current === thisRead) setState({ kind: 'ready', held });
    } catch {
      if (reads.current === thisRead) {
        setState((current) => (current.kind === 'ready' ? current : { kind: 'failed' }));
      }
    }
  }, [api, isEnabled]);

  const refresh = useCallback(() => void reload(), [reload]);
  useEffect(refresh, [refresh]);
  useRefreshWhileVisible(refresh);

  function retry() {
    setState({ kind: 'loading' });
    refresh();
  }

  return { state, refresh, retry };
}
