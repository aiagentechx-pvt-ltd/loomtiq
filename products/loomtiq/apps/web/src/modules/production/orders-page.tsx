import { useState } from 'react';
import { useNavigate } from 'react-router';
import { httpProductionApi, OrderListScreen } from '@loomtiq/production/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { writingFor } from './production-lookups';

/** Route chunk. The order list loads with this page, not with the shell entry. */
export default function OrdersPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpProductionApi());

  if (!menu) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <OrderListScreen
      api={api}
      grants={menu.menus}
      onOpen={(orderId) => void navigate(`/production/orders/${encodeURIComponent(orderId)}`)}
      onNew={writingFor(menu) ? () => void navigate('/production/orders/new') : undefined}
    />
  );
}
