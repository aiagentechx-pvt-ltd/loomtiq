import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import type { InboundBoardRow } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpGateApi } from '@loomtiq/gate/ui';
import { httpInventoryReadApi } from '@loomtiq/inventory/ui';
import {
  CloseRestDialog,
  httpPurchasingApi,
  InboundBoard,
  NO_ACCESS,
  type CloseRestDialogProps,
} from '@loomtiq/purchasing/ui';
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

/**
 * The dialog with the reasons of the switched-on packs. A failed read counts as no reason (#2119 TC5):
 * without one the rest cannot be closed, and opening the dialog again reads them again.
 */
function CloseRestWithPackReasons({ api, ...props }: Omit<CloseRestDialogProps, 'reasons'>) {
  const readReasons = useCallback(
    () =>
      api.restClosureReasons().then(
        ({ rows }) => rows,
        () => [],
      ),
    [api],
  );
  const reasons = useLoaded(readReasons);
  return (
    <CloseRestDialog
      api={api}
      reasons={reasons.kind === 'ready' ? reasons.value : null}
      {...props}
    />
  );
}

/** Where the board's actions go. */
function useInboundNavigation() {
  const navigate = useNavigate();
  const open = (address: string) => {
    void navigate(address);
  };
  return {
    openGate: () => open(GATE_PATH),
    openNewExpectedReceipt: () => open(NEW_EXPECTED_RECEIPT_PATH),
    openPutAway: () => open(PUT_AWAY_PATH),
    rowLinks: {
      onOpenRow: ({ expectedReceiptId, goodsReceiptId }: InboundBoardRow) => {
        if (expectedReceiptId !== null) {
          open(receivingAddress(expectedReceiptId, goodsReceiptId));
        }
      },
      onReceiveRest: (expectedReceiptId: string) => open(receivingAddress(expectedReceiptId, null)),
      onPrintLabels: (expectedReceiptId: string) =>
        open(`/purchasing/labels/${encodeURIComponent(expectedReceiptId)}`),
      onOpenGatePass: (expectedReceiptId: string) =>
        open(`/purchasing/gate-pass/${encodeURIComponent(expectedReceiptId)}`),
    },
  };
}

/** Route chunk. The inbound board loads with this page, not with the shell entry. */
export default function InboundPage() {
  const session = useSession();
  const { openGate, openPutAway, openNewExpectedReceipt, rowLinks } = useInboundNavigation();
  const [api, setApi] = useState(() => httpPurchasingApi());
  const [closingReceiptId, setClosingReceiptId] = useState<string | null>(null);
  const [gateApi] = useState(() => httpGateApi());
  const [inventoryApi] = useState(() => httpInventoryReadApi());
  const menu = session.menu;
  const { postings, onOpenPostings } = usePostingState(menu);
  if (!menu || !allowsScreen(menu, 'purchasing.expected-receipt.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const canViewStock = allowsScreen(menu, 'inventory.stock.view');
  const canOpenGate = allowsScreen(menu, GATE_PERMISSION);
  const canCloseRest = allows(menu, 'purchasing.goods-receipt.save');
  const canOpenPutAway = allowsScreen(menu, PUT_AWAY_PERMISSION);
  const leaveClosing = () => setClosingReceiptId(null);
  // The board reads again for a new client, and keeps its tab and filters.
  const showClosed = () => {
    leaveClosing();
    setApi(httpPurchasingApi());
  };
  return (
    <>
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
        {...rowLinks}
        onCloseRest={canCloseRest ? setClosingReceiptId : undefined}
      />
      {closingReceiptId === null ? null : (
        <CloseRestWithPackReasons
          api={api}
          expectedReceiptId={closingReceiptId}
          onClosed={showClosed}
          onCancel={leaveClosing}
        />
      )}
    </>
  );
}
