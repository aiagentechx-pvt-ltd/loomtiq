import { useState } from 'react';
import { DockDoorScreen, httpGateApi } from '@loomtiq/gate/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk. The dock doors load with this page, not with the shell entry. */
export default function DockDoorsPage() {
  const menu = useSession().menu;
  const [api] = useState(() => httpGateApi());
  if (!menu || !allowsScreen(menu, 'gate.dock-door.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <DockDoorScreen api={api} canSave={allows(menu, 'gate.dock-door.save')} />;
}
