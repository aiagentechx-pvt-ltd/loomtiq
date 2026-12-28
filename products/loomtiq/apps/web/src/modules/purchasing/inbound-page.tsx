import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpGateApi } from '@loomtiq/gate/ui';
import { httpInventoryReadApi } from '@loomtiq/inventory/ui';
import { httpPurchasingApi, InboundBoard, NO_ACCESS } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { usePostingState } from '../integration/posting-state';
import { allows, allowsScreen } from '../registry';
import { canEnterExpectedReceipt, canReplaceExpectedReceipt } from './expected-receipt-access';
import { InboundDockSchedule } from './inbound-dock-schedule';
import { receivingAddress } from './receiving-address';

const GATE_PATH = '/purchasing/gate';
const NEW_EXPECTED_RECEIPT_PATH = '/purchasing/inbound/new';
const PUT_AWAY_PATH = '/inventory/put-away';
const GATE_PERMISSION = 'gate.visit.view';
const PUT_AWAY_PERMISSION = 'inventory.put-away.save';
/** Each tile reads one row to learn a total, so a page of one is enough. */
const TILE_PAGE_SIZE = 1;

/** The board offers an action only when it is given one. */
function actionWhen(isAllowed: boolean, action: () => void): (() => void) | undefined {
  return isAllowed ? action : undefined;
}

/** Route chunk. The inbound board loads with this page, not with the shell entry. */
export default function InboundPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpPurchasingApi());
  const [gateApi] = useState(() => httpGateApi());
  const [inventoryApi] = useState(() => httpInventoryReadApi());
  const menu = session.menu;
  const { postings, onOpenPostings } = usePostingState(menu);
  if (!menu || !allowsScreen(menu, 'purchasing.expected-receipt.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const canViewStock = allowsScreen(menu, 'inventory.stock.view');
  const canOpenGate = allowsScreen(menu, GATE_PERMISSION);
  const canOpenPutAway = allowsScreen(menu, PUT_AWAY_PERMISSION);
  const openGate = () => void navigate(GATE_PATH);
  const openNewExpectedReceipt = () => void navigate(NEW_EXPECTED_RECEIPT_PATH);
  const openPutAway = () => void navigate(PUT_AWAY_PATH);
  return (
    <InboundBoard
      api={api}
      packingListApi={allows(menu, 'purchasing.expected-receipt.save') ? api : undefined}
      replaceApi={canReplaceExpectedReceipt(menu) ? api : undefined}
      onNewExpectedReceipt={actionWhen(canEnterExpectedReceipt(menu), openNewExpectedReceipt)}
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
      onOpenGate={actionWhen(canOpenGate, openGate)}
      onOpenPutAway={actionWhen(canOpenPutAway, openPutAway)}
      dockSchedule={<InboundDockSchedule gateApi={gateApi} purchasing={api} menu={menu} />}
      postings={postings}
      onOpenPostings={onOpenPostings}
      onGateIn={actionWhen(canOpenGate, openGate)}
      onOpenRow={(row) => {
        if (row.expectedReceiptId !== null) {
          void navigate(receivingAddress(row.expectedReceiptId, row.goodsReceiptId));
        }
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
