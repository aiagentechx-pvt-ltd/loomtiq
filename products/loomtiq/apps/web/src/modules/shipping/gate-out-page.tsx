import { useState } from 'react';
import { AccessDenied } from '@loomtiq/ui/shell';
import { GateOutScreen, httpShippingApi } from '@loomtiq/shipping/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The gate-out screen loads with this page, not with the shell entry. */
export default function GateOutPage() {
  const menu = useSession().menu;
  const [api] = useState(() => httpShippingApi());

  if (!menu || !allowsScreen(menu, 'shipping.gate-out.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <GateOutScreen api={api} />;
}
