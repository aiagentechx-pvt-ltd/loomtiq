import { useCallback } from 'react';
import type { GateStopReason } from '@loomtiq/contracts';
import type { GateApi } from '@loomtiq/gate/ui';
import { useLatestRead } from '../use-latest-read';

const noReasons: readonly GateStopReason[] = [];

/**
 * The edition's reasons to hold or turn a vehicle away. Null while they load, and none for a person
 * who may not view stops. When they cannot be read there are none, and `stopReasonsFailed` carries
 * the retry; the rest of the gate page works.
 */
export function useStopReasons(api: Pick<GateApi, 'stopReasons'>, canViewStops: boolean) {
  const read = useCallback(
    async () => (canViewStops ? api.stopReasons() : noReasons),
    [api, canViewStops],
  );
  const { value, refresh } = useLatestRead<readonly GateStopReason[] | 'failed'>(read, 'failed');
  return value === 'failed'
    ? { stopReasons: noReasons, stopReasonsFailed: { onRetry: refresh } }
    : { stopReasons: value, stopReasonsFailed: undefined };
}
