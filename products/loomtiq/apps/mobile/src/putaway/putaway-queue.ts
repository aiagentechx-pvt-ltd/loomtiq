import { useCallback, useEffect, useRef, useState } from 'react';
import {
  inventoryReadLimits,
  inventoryReadPaths,
  putAwayQueuePageSchema,
  workingContextSchema,
  type PutAwayQueueRow,
} from '@loomtiq/contracts';
import type { FieldApi, Reachability } from '@loomtiq/mobile-kit';
import { useFieldApi } from '../api/field-api-context';

/** The auth routes are the only ones served without the `/v1` prefix. */
const AUTH_CONTEXT_PATH = '/auth/context';

export type QueueLoad =
  { kind: 'loading' } | { kind: 'ready'; rows: readonly PutAwayQueueRow[] } | { kind: 'failed' };

/** The branch's business date: still being read, unreadable, not set for the person (Q1), or known. */
export type BusinessDateLoad =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'none' } | { kind: 'date'; date: string };

/** Every row of the released bucket: the queue is paged, so the next page is read until none is left. */
async function readQueue(api: FieldApi, pageToken?: string): Promise<PutAwayQueueRow[]> {
  const token = pageToken === undefined ? '' : `&pageToken=${encodeURIComponent(pageToken)}`;
  const path = `${inventoryReadPaths.putAwayQueue}?bucket=released&pageSize=${inventoryReadLimits.pageSizeMax}${token}`;
  const page = await api.read(path, putAwayQueuePageSchema);
  if (page.nextPageToken === null) return page.rows;
  return [...page.rows, ...(await readQueue(api, page.nextPageToken))];
}

/**
 * The released queue. `reread` reads it again and keeps the rows on screen until the answer comes,
 * so a unit being worked on stays; `restart` empties it first, after a put-away. An older read's
 * late answer is dropped. `round` counts the reads, for what is read together with the queue.
 */
export function useQueue() {
  const api = useFieldApi();
  const [load, setLoad] = useState<QueueLoad>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    readQueue(api).then(
      (rows) => {
        if (current) setLoad({ kind: 'ready', rows });
      },
      // The connection strip already reports a failed call. Rows already shown stay: a failed re-read must not drop a unit in hand.
      () => {
        if (current) setLoad((before) => (before.kind === 'ready' ? before : { kind: 'failed' }));
      },
    );
    return () => {
      current = false;
    };
  }, [api, round]);
  const reread = useCallback(() => setRound((before) => before + 1), []);
  const restart = useCallback(() => {
    setLoad({ kind: 'loading' });
    setRound((before) => before + 1);
  }, []);
  return { load, round, reread, restart };
}

/** The branch's business date, read again with every queue read (a shift can cross the branch's midnight). */
export function useBusinessDate(round: number): BusinessDateLoad {
  const api = useFieldApi();
  const [businessDate, setBusinessDate] = useState<BusinessDateLoad>({ kind: 'loading' });
  useEffect(() => {
    let current = true;
    api.read(AUTH_CONTEXT_PATH, workingContextSchema).then(
      ({ businessDate: date }) => {
        if (current)
          setBusinessDate(typeof date === 'string' ? { kind: 'date', date } : { kind: 'none' });
      },
      () => {
        if (current) setBusinessDate({ kind: 'failed' });
      },
    );
    return () => {
      current = false;
    };
  }, [api, round]);
  return businessDate;
}

/** Calls `onReturn` when the connection comes back after it was lost. */
export function useWhenConnectionReturns(connection: Reachability, onReturn: () => void): void {
  const before = useRef(connection);
  useEffect(() => {
    if (before.current === 'offline' && connection === 'online') onReturn();
    before.current = connection;
  }, [connection, onReturn]);
}
