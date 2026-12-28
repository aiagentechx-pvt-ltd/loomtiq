import { useCallback, useEffect, useRef, useState } from 'react';
import type { DockDoor } from '@loomtiq/contracts';
import type { GateApi } from '@loomtiq/gate/ui';

/**
 * The active dock doors of the branch, and a function to read them again. Null until the first
 * answer, and none for a person who may not view doors. When the first read fails there are none,
 * so the door parts of the gate page are off; when a later one fails, the doors read before it stay.
 */
export function useActiveDoors(api: Pick<GateApi, 'dockDoors'>, canViewDoors: boolean) {
  const [doors, setDoors] = useState<readonly DockDoor[] | null>(null);
  /** Counts the reads, so an answer that comes after a newer read is dropped. */
  const reads = useRef(0);

  const refresh = useCallback(async () => {
    if (!canViewDoors) return;
    reads.current += 1;
    const thisRead = reads.current;
    try {
      const { rows } = await api.dockDoors({ status: 'active' });
      if (reads.current === thisRead) setDoors(rows);
    } catch {
      if (reads.current === thisRead) setDoors((known) => known ?? []);
    }
  }, [api, canViewDoors]);

  useEffect(() => void refresh(), [refresh]);

  const refreshDoors = useCallback(() => void refresh(), [refresh]);
  return { doors: canViewDoors ? doors : [], refreshDoors };
}
