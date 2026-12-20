import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpGateApi } from '@loomtiq/gate/ui';
import { httpInventoryReadApi } from '@loomtiq/inventory/ui';
import { httpPurchasingApi, InboundBoard, NO_ACCESS } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

const GATE_PATH = '/purchasing/gate';
const PUT_AWAY_PATH = '/inventory/put-away';
const GATE_PERMISSION = 'gate.visit.view';
const PUT_AWAY_PERMISSION = 'inventory.put-away.save';
/** Each tile reads one row to learn a total, so a page of one is enough. */
const TILE_PAGE_SIZE = 1;

/** Route chunk. The inbound board loads with this page, not with the shell entry. */
export default function InboundPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpPurchasingApi());
  const [gateApi] = useState(() => httpGateApi());
  const [inventoryApi] = useState(() => httpInventoryReadApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'purchasing.expected-receipt.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const canViewStock = allowsScreen(menu, 'inventory.stock.view');
  const canOpenGate = allowsScreen(menu, GATE_PERMISSION);
  const canOpenPutAway = allowsScreen(menu, PUT_AWAY_PERMISSION);
  const openGate = () => {
    void navigate(GATE_PATH);
  };
  const openPutAway = () => {
    void navigate(PUT_AWAY_PATH);
  };
  return (
    <InboundBoard
      api={api}
      packingListApi={api}
      vehiclesOnSite={
        canOpenGate
          ? async () => (await gateApi.onSite({ pageSize: TILE_PAGE_SIZE })).total
          : NO_ACCESS
      }
      awaitingPutAway={
        canViewStock
          ? async () =>
              (await inventoryApi.putAwayQueue({ bucket: 'released', pageSize: TILE_PAGE_SIZE }))
                .counts.released
          : NO_ACCESS
      }
      onOpenGate={canOpenGate ? openGate : undefined}
      onOpenPutAway={canOpenPutAway ? openPutAway : undefined}
      onGateIn={canOpenGate ? openGate : undefined}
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
