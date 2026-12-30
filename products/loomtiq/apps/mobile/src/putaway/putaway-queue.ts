import { useCallback, useEffect, useRef, useState } from 'react';
import {
  inventoryReadLimits,
  inventoryReadPaths,
  putAwayQueuePageSchema,
  workingContextSchema,
  type PutAwayQueueRow,
} from '@loomtiq/contracts';
import type { FieldApi } from '@loomtiq/mobile-kit';
import { useFieldApi } from '../api/field-api-context';

/** The auth routes are the only ones served without the `/v1` prefix. */
export const AUTH_CONTEXT_PATH = '/auth/context';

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

/** What a read of the branch's business date came to. */
type BusinessDateRead = Exclude<BusinessDateLoad, { kind: 'loading' }>;
/** Reads the branch's business date for a command about to be sent. */
export type ReadDateNow = () => Promise<BusinessDateRead>;

/** What `make` gives with the date of now, or nothing when there is no date. */
export async function makeWithDateNow<Made>(
  readDateNow: ReadDateNow,
  make: (businessDate: string) => Made,
): Promise<Made | undefined> {
  const now = await readDateNow();
  return now.kind === 'date' ? make(now.date) : undefined;
}

async function readBusinessDate(api: FieldApi): Promise<BusinessDateRead> {
  try {
    const { businessDate } = await api.read(AUTH_CONTEXT_PATH, workingContextSchema);
    return typeof businessDate === 'string'
      ? { kind: 'date', date: businessDate }
      : { kind: 'none' };
  } catch {
    // The connection strip already reports a failed call, and the send button says why it is off.
    return { kind: 'failed' };
  }
}

/**
 * The branch's business date, read again with every round: it decides whether a send may start. A
 * screen can stay open past the branch's midnight, so a new command takes its date from
 * `readDateNow`. That read counts as failed once the screen is gone: the work can then be entered
 * again, so it must not be sent as well.
 */
export function useBusinessDate(round: number) {
  const api = useFieldApi();
  const [businessDate, setBusinessDate] = useState<BusinessDateLoad>({ kind: 'loading' });
  const here = useRef(true);
  useEffect(() => {
    let current = true;
    void readBusinessDate(api).then((read) => {
      if (current) setBusinessDate(read);
    });
    return () => {
      current = false;
    };
  }, [api, round]);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const readDateNow: ReadDateNow = useCallback(async () => {
    const read = await readBusinessDate(api);
    if (!here.current) return { kind: 'failed' };
    setBusinessDate(read);
    return read;
  }, [api]);
  return { businessDate, readDateNow };
}
