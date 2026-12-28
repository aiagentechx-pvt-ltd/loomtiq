import { useCallback } from 'react';
import type { WorklistRow } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import { furtherRound } from './follow-up-standard';
import type { QualityReadApi } from './quality-read-api';

/**
 * The number of the request a further round follows. The row only has its id, so the number is
 * read. Null for a first round, while it loads, and when it cannot be read.
 */
export function useFollowedNumber(
  api: Pick<QualityReadApi, 'request'>,
  row: WorklistRow,
): string | null {
  const followedId = furtherRound(row) === null ? null : (row.previousRequestId ?? null);
  const load = useCallback(
    async () => (followedId === null ? null : await api.request(followedId)),
    [api, followedId],
  );
  const followed = useLoaded(load);
  return followed.kind === 'ready' ? (followed.value?.number ?? null) : null;
}
