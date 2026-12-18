import { useMemo } from 'react';
import { DeviceScreen, createHttpDeviceApi } from '@loomtiq/access/ui';
import { useSession } from '../../session/session';

/** Route chunk: the shared floor devices, listed, enrolled and revoked. */
export default function DevicePage() {
  const session = useSession();
  const api = useMemo(() => createHttpDeviceApi(), []);
  return <DeviceScreen api={api} grants={session.menu?.menus ?? []} />;
}
