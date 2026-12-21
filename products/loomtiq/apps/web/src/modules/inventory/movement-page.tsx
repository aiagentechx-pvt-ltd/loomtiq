import { useState } from 'react';
import { useParams } from 'react-router';
import { httpInventoryReadApi, MovementScreen } from '@loomtiq/inventory/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

const MOVEMENTS_HREF = '/inventory/movements';

/** Route chunk. The movement screen draws its own frame, so the route owns it. */
export default function MovementPage() {
  const menu = useSession().menu;
  const params = useParams();
  const [api] = useState(() => httpInventoryReadApi());
  const movementId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!menu || !allowsScreen(menu, 'inventory.ledger.view') || !movementId) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <MovementScreen api={api} movementId={movementId} listHref={MOVEMENTS_HREF} />;
}
