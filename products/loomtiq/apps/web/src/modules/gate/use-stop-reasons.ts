import { useCallback } from 'react';
import type { GateStopReason } from '@loomtiq/contracts';
import type { GateApi } from '@loomtiq/gate/ui';
import { useLatestRead } from '../use-latest-read';

const noReasons: readonly GateStopReason[] = [];

/**
 * The edition's reasons to hold or turn a vehicle away, read once. Null while they load, and none
 * for a person who may not view stops. A failed read gives none too: the hold card is then off and
 * says so, and the rest of the gate page works.
 */
export function useStopReasons(api: Pick<GateApi, 'stopReasons'>, canViewStops: boolean) {
  const read = useCallback(
    async () => (canViewStops ? api.stopReasons() : noReasons),
    [api, canViewStops],
  );
  return useLatestRead(read, noReasons).value;
}
