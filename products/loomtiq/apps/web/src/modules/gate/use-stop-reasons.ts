import { useEffect, useState } from 'react';
import { z } from 'zod';
import { gateStopReadPaths, gateStopReasonSchema, type GateStopReason } from '@loomtiq/contracts';

const reasonsEnvelopeSchema = z.object({ ['data']: z.array(gateStopReasonSchema) });

async function readStopReasons(): Promise<GateStopReason[]> {
  const response = await fetch(gateStopReadPaths.reasons, { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error('The reasons to stop a vehicle could not be loaded.');
  }
  const envelope = reasonsEnvelopeSchema.parse(await response.json());
  return envelope['data'];
}

/**
 * The edition's reasons to hold or turn a vehicle away, read once. Null while they load, and none
 * for a person who may not view stops. A failed read gives none too: the hold card is then off and
 * says so, and the rest of the gate page works.
 */
export function useStopReasons(canViewStops: boolean): readonly GateStopReason[] | null {
  const [reasons, setReasons] = useState<readonly GateStopReason[] | null>(null);

  useEffect(() => {
    if (!canViewStops) return;
    let cancelled = false;
    void readStopReasons()
      .catch((): GateStopReason[] => [])
      .then((read) => {
        if (!cancelled) setReasons(read);
      });
    return () => {
      cancelled = true;
    };
  }, [canViewStops]);

  return canViewStops ? reasons : [];
}
