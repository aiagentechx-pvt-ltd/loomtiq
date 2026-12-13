import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { GatePassSheet, httpPurchasingApi } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk. The gate pass loads with this page, not with the shell entry. */
export default function GatePassPage() {
  const { menu } = useSession();
  const receiptPath = useParams()['*'] ?? '';
  const [purchasing] = useState(() => httpPurchasingApi());
  const [receiptId] = receiptPath.split('/');

  if (!menu || !allowsScreen(menu, 'purchasing.expected-receipt.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  // The pass belongs to a receipt; the user picks one from the inbound board.
  if (!receiptId) {
    return <Navigate to="/purchasing/inbound" replace />;
  }

  return (
    <GatePassSheet
      api={purchasing}
      expectedReceiptId={receiptId}
      canIssue={allows(menu, 'purchasing.gate-pass.save')}
    />
  );
}
