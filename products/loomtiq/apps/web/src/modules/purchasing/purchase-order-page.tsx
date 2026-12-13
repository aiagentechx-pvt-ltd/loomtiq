import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpDocumentHistoryApi,
  httpPurchasingApi,
  PurchaseOrderDetailScreen,
} from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. Purchase-order detail loads with this page, not with the shell entry. */
export default function PurchaseOrderPage() {
  const session = useSession();
  const params = useParams();
  const [api] = useState(() => httpPurchasingApi());
  const [historyApi] = useState(() => httpDocumentHistoryApi());
  const menu = session.menu;
  const purchaseOrderId = (params['*'] ?? '').split('/').find((part) => part !== '');

  if (!menu || !allowsScreen(menu, 'purchasing.purchase-order.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  // The menu link carries no order; the user picks one from the list.
  if (!purchaseOrderId) {
    return <Navigate to="/purchasing/purchase-orders" replace />;
  }

  return (
    <PurchaseOrderDetailScreen
      api={api}
      historyApi={historyApi}
      purchaseOrderId={purchaseOrderId}
    />
  );
}
