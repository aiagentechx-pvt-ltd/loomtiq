import { useEffect, useState } from 'react';
import type { PlaceRack } from '@loomtiq/contracts';
import type { InventoryReadApi } from './inventory-read-api';

export type PlaceRackLoad =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rack: PlaceRack };

/** What the last read of one place's rack left: its answer, or that it failed. */
type PlaceRackReply = { locationId: string } & (
  { failed: true } | { failed: false; rack: PlaceRack }
);

/**
 * The rack of the place chosen with Change: one read each time the place or the refresh token
 * changes, none while no place is chosen. A reply that arrives after the place changed again is ignored, and a reply
 * for an earlier place is never shown as loaded for the current one.
 */
export function usePlaceRack(
  api: InventoryReadApi,
  locationId: string | null,
  refreshToken: number,
): { state: PlaceRackLoad; retry: () => void } {
  const [reply, setReply] = useState<PlaceRackReply | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (locationId === null) {
      return undefined;
    }
    let isStale = false;
    setReply(null);
    api.placeRack(locationId).then(
      (rack) => {
        if (!isStale) {
          setReply({ locationId, failed: false, rack });
        }
      },
      () => {
        if (!isStale) {
          setReply({ locationId, failed: true });
        }
      },
    );
    return () => {
      isStale = true;
    };
  }, [api, locationId, attempt, refreshToken]);

  return {
    state: placeRackLoad(locationId, reply),
    retry: () => {
      setAttempt((count) => count + 1);
    },
  };
}

function placeRackLoad(locationId: string | null, reply: PlaceRackReply | null): PlaceRackLoad {
  if (locationId === null) {
    return { kind: 'idle' };
  }
  if (reply === null || reply.locationId !== locationId) {
    return { kind: 'loading' };
  }
  return reply.failed ? { kind: 'failed' } : { kind: 'ready', rack: reply.rack };
}
