import { useCallback, useEffect, useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import type { AssignmentPlace } from './admin-api';
import type { DeviceApi } from './device-api';

/** The branches an administrator may name, and how a device or branch id reads on screen. */
export function usePlaces(api: DeviceApi) {
  const [places, setPlaces] = useState<AssignmentPlace[]>([]);
  useEffect(() => {
    let cancelled = false;
    api
      .listPlaces()
      .then((result) => {
        if (!cancelled && result.ok) {
          setPlaces(result.data);
        }
      })
      .catch(() => {
        // Without branches the enrol dialog offers none, and the list shows the branch id.
      });
    return () => {
      cancelled = true;
    };
  }, [api]);
  const branchName = useCallback(
    (id: string) => places.find((place) => place.id === id)?.name ?? id,
    [places],
  );
  const labelOf = (device: DeviceData | undefined) =>
    device ? [branchName(device.branchId), device.locationLabel].filter(Boolean).join(', ') : '';
  return { places, branchName, labelOf };
}
