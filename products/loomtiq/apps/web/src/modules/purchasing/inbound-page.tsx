import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpPurchasingApi, InboundBoard } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The inbound board loads with this page, not with the shell entry. */
export default function InboundPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpPurchasingApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'purchasing.expected-receipt.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <InboundBoard
      api={api}
      packingListApi={api}
      onOpenRow={(row) => {
        if (row.expectedReceiptId === null) {
          return;
        }
        const receivingPath = `/purchasing/receiving/${encodeURIComponent(row.expectedReceiptId)}`;
        const goodsReceiptQuery =
          row.goodsReceiptId === null
            ? ''
            : `?goodsReceipt=${encodeURIComponent(row.goodsReceiptId)}`;
        void navigate(`${receivingPath}${goodsReceiptQuery}`);
      }}
      onPrintLabels={(expectedReceiptId) => {
        void navigate(`/purchasing/labels/${encodeURIComponent(expectedReceiptId)}`);
      }}
      onOpenGatePass={(expectedReceiptId) => {
        void navigate(`/purchasing/gate-pass/${encodeURIComponent(expectedReceiptId)}`);
      }}
    />
  );
}
