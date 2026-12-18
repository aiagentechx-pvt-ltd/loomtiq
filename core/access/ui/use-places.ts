import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { DeviceApi, DevicePlace } from './device-api';

/** The branches an administrator may name, and how a device or branch id reads on screen. */
export function usePlaces(api: DeviceApi) {
  const t = useMessages();
  const [places, setPlaces] = useState<DevicePlace[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const loadFailed = () => {
      if (!cancelled) {
        setFailed(true);
      }
    };
    api
      .listPlaces()
      .then((result) => {
        if (cancelled) {
          return;
        }
        if (result.ok) {
          setPlaces(result.data);
        } else {
          loadFailed();
        }
      })
      .catch(loadFailed);
    return () => {
      cancelled = true;
    };
  }, [api, attempt]);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((count) => count + 1);
  }, []);
  const branchName = useCallback(
    (id: string) => places.find((place) => place.id === id)?.name ?? id,
    [places],
  );
  /** A new device goes to an active branch. Inactive ones stay in `places` so old devices keep their branch name. */
  const activePlaces = useMemo(() => places.filter((place) => place.active !== false), [places]);
  const labelOf = (device: DeviceData | undefined) => {
    if (!device) {
      return '';
    }
    const branch = branchName(device.branchId);
    return device.locationLabel
      ? t('access.devices.place', { branch, place: device.locationLabel })
      : branch;
  };
  return { places, activePlaces, branchName, labelOf, placesFailed: failed, retryPlaces: retry };
}
