import { useCallback, useEffect, useRef, useState } from 'react';
import type { DockDoor } from '@loomtiq/contracts';
import type { GateApi } from './gate-api';

export type DockDoorsState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; doors: readonly DockDoor[] };

/** Every door of the branch. While they are read again no old row is shown, so none is edited. */
export function useDockDoors(api: Pick<GateApi, 'dockDoors'>) {
  const [state, setState] = useState<DockDoorsState>({ kind: 'loading' });
  /** Counts the reads, so an answer that comes after a newer read is dropped. */
  const reads = useRef(0);

  const reload = useCallback(async () => {
    reads.current += 1;
    const thisRead = reads.current;
    setState({ kind: 'loading' });
    try {
      const { rows } = await api.dockDoors();
      if (reads.current === thisRead) setState({ kind: 'ready', doors: rows });
    } catch {
      if (reads.current === thisRead) setState({ kind: 'failed' });
    }
  }, [api]);

  useEffect(() => void reload(), [reload]);

  return { state, reload: () => void reload() };
}
