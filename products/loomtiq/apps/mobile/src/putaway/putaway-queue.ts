import { useEffect, useState } from 'react';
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
const AUTH_CONTEXT_PATH = '/auth/context';

export type QueueLoad =
  { kind: 'loading' } | { kind: 'ready'; rows: readonly PutAwayQueueRow[] } | { kind: 'failed' };

/** Every row of the released bucket: the queue is paged, so the next page is read until none is left. */
async function readQueue(api: FieldApi, pageToken?: string): Promise<PutAwayQueueRow[]> {
  const token = pageToken === undefined ? '' : `&pageToken=${encodeURIComponent(pageToken)}`;
  const path = `${inventoryReadPaths.putAwayQueue}?bucket=released&pageSize=${inventoryReadLimits.pageSizeMax}${token}`;
  const page = await api.read(path, putAwayQueuePageSchema);
  if (page.nextPageToken === null) return page.rows;
  return [...page.rows, ...(await readQueue(api, page.nextPageToken))];
}

/** The released queue; reading it again after a put-away is a new `round`. */
export function useQueue(round: number): QueueLoad {
  const api = useFieldApi();
  const [load, setLoad] = useState<QueueLoad>({ kind: 'loading' });
  useEffect(() => {
    let current = true;
    setLoad({ kind: 'loading' });
    readQueue(api).then(
      (rows) => {
        if (current) setLoad({ kind: 'ready', rows });
      },
      // The connection strip already reports a failed call.
      () => {
        if (current) setLoad({ kind: 'failed' });
      },
    );
    return () => {
      current = false;
    };
  }, [api, round]);
  return load;
}

/** The branch's business date, read each time the screen opens; null when the person has none (Q1). */
export function useBusinessDate(): string | null | undefined {
  const api = useFieldApi();
  const [businessDate, setBusinessDate] = useState<string | null>();
  useEffect(() => {
    let current = true;
    api.read(AUTH_CONTEXT_PATH, workingContextSchema).then(
      (context) => {
        if (current) setBusinessDate(context.businessDate ?? null);
      },
      () => {
        if (current) setBusinessDate(null);
      },
    );
    return () => {
      current = false;
    };
  }, [api]);
  return businessDate;
}
