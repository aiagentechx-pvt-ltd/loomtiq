import { useCallback, useState } from 'react';
import type { Reachability } from '@loomtiq/mobile-kit';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { useStopReasons } from './use-stop-reasons';
import { useStopRights, type StopRights } from './use-stop-rights';

/** What the person may do about a vehicle at the gate, with the pack's reasons, or why not now. */
export function useStopChoices(connection: Reachability) {
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const rights = useStopRights(round);
  const { reasons, isFailed, offReasonKey } = useStopReasons(round);
  // Rights that could not be read hide nothing: the buttons are off and say so.
  const areRightsUnread = rights.kind === 'failed';
  const isAllowed = (right: keyof StopRights) =>
    areRightsUnread || (rights.kind === 'ready' && rights.value[right]);
  return {
    canHold: isAllowed('canHold'),
    canDecide: isAllowed('canDecide'),
    areRightsUnread,
    reasons,
    isFailed: areRightsUnread || isFailed,
    offReasonKey: areRightsUnread ? ('floor.gate.stop.off.rights' as const) : offReasonKey,
    readAgain,
  };
}

export type StopChoices = ReturnType<typeof useStopChoices>;
