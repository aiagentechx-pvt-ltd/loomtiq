import { useCallback } from 'react';
import type { WorklistRow } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import { furtherRound } from './follow-up-standard';
import type { QualityReadApi } from './quality-read-api';

/**
 * The number of the request a further round follows. The row only has its id, so the number is
 * read: one read for each further round on the board, and few lots have one. Null for a first round,
 * while it loads, and when it cannot be read: the card still names the round, and the inspector
 * can work without the number.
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
