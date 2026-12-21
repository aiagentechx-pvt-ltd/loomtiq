import { useState } from 'react';
import { httpInventoryReadApi, MovementList } from '@loomtiq/inventory/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The movements list loads with this page, not with the shell entry. */
export default function MovementsPage() {
  const menu = useSession().menu;
  const [api] = useState(() => httpInventoryReadApi());
  if (!menu || !allowsScreen(menu, 'inventory.ledger.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <MovementList
      api={api}
      movementHref={(movementId) => `/inventory/movement/${encodeURIComponent(movementId)}`}
    />
  );
}
