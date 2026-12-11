import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpPurchasingApi, PurchaseOrderList } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The purchase-order list loads with this page, not with the shell entry. */
export default function PurchaseOrdersPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpPurchasingApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'purchasing.purchase-order.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <PurchaseOrderList
      api={api}
      orderImportApi={api}
      onOpenOrder={(row) => {
        void navigate(`/purchasing/purchase-orders/${encodeURIComponent(row.id)}`);
      }}
    />
  );
}
