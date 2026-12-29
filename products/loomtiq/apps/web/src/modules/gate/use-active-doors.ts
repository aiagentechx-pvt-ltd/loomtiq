import { useCallback } from 'react';
import type { DockDoor } from '@loomtiq/contracts';
import type { GateApi } from '@loomtiq/gate/ui';
import { useLatestRead } from '../use-latest-read';

const noDoors: readonly DockDoor[] = [];

/**
 * The active dock doors of the branch, and a function to read them again. Null until the first
 * answer, and none for a person who may not view doors. When the first read fails there are none
 * and `hasDoorsReadFailed` is true, until a later read brings the doors.
 */
export function useActiveDoors(api: Pick<GateApi, 'dockDoors'>, canViewDoors: boolean) {
  const read = useCallback(
    async () => (canViewDoors ? (await api.dockDoors({ status: 'active' })).rows : noDoors),
    [api, canViewDoors],
  );
  const { value, refresh } = useLatestRead<readonly DockDoor[] | 'failed'>(read, 'failed');
  const hasDoorsReadFailed = value === 'failed';
  return { doors: hasDoorsReadFailed ? noDoors : value, hasDoorsReadFailed, refreshDoors: refresh };
}
