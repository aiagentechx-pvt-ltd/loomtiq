import { useCallback, useEffect, useRef, useState } from 'react';
import type { DockSchedule } from '@loomtiq/contracts';
import type { GateApi } from './gate-api';
import { useRefreshWhileVisible } from './use-refresh-while-visible';

export type DockScheduleState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; schedule: DockSchedule };

interface DockScheduleQuestion {
  api: Pick<GateApi, 'dockSchedule'>;
  slotDate: string;
  /** Another number after a slot was written, so that the schedule is read again. */
  revision: number;
}

const loading: DockScheduleState = { kind: 'loading' };

/**
 * The doors of the branch on one date. It is read again on the interval of the waiting figures; the
 * schedule shown stays while that runs, and when it fails.
 */
export function useDockSchedule({ api, slotDate, revision }: DockScheduleQuestion) {
  /** The last answer, with the date it is for: an answer for another date is not shown. */
  const [answer, setAnswer] = useState({ slotDate, state: loading });
  /** Counts the reads, so an answer that comes after a newer read is dropped. */
  const reads = useRef(0);

  const read = useCallback(async () => {
    reads.current += 1;
    const thisRead = reads.current;
    try {
      const schedule = await api.dockSchedule({ slotDate });
      if (reads.current === thisRead) setAnswer({ slotDate, state: { kind: 'ready', schedule } });
    } catch {
      if (reads.current !== thisRead) return;
      setAnswer((last) =>
        last.slotDate === slotDate && last.state.kind === 'ready'
          ? last
          : { slotDate, state: { kind: 'failed' } },
      );
    }
  }, [api, slotDate]);

  useEffect(() => void read(), [read, revision]);

  const refresh = useCallback(() => void read(), [read]);
  useRefreshWhileVisible(refresh);

  function retry() {
    setAnswer({ slotDate, state: loading });
    void read();
  }

  return { state: answer.slotDate === slotDate ? answer.state : loading, retry };
}
