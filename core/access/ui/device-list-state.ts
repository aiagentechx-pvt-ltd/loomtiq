import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import type { DeviceApi } from './device-api';

export type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; devices: DeviceData[] };

async function readLoad(api: DeviceApi): Promise<Load> {
  try {
    const result = await api.listDevices();
    return result.ok
      ? { kind: 'ready', devices: result.data }
      : { kind: 'failed', code: result.failure.code };
  } catch {
    return { kind: 'failed', code: null };
  }
}

/** The device list. `read` shows the loading state; `refresh` reads again without it, so the tab, search and branch filter stay. */
export function useDeviceList(api: DeviceApi) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [refreshFailed, setRefreshFailed] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    const next = await readLoad(api);
    if (mine !== request.current) {
      return;
    }
    // A list already on screen stays when a background read fails; the screen says it may be out of date.
    setLoad((current) => (next.kind === 'failed' && current.kind === 'ready' ? current : next));
    setRefreshFailed(next.kind === 'failed');
  }, [api]);
  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    await refresh();
  }, [refresh]);
  /** Changes the list from what an action answered. A read still in flight is dropped, so it cannot undo the change. */
  const change = useCallback((update: (load: Load) => Load) => {
    request.current += 1;
    setLoad(update);
  }, []);
  useEffect(() => {
    void read();
  }, [read]);
  return { load, read, refresh, change, refreshFailed };
}
