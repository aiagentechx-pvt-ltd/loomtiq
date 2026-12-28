import type { InboundBoardRow } from '@loomtiq/contracts';
import { Button, RowMenu, type RowMenuItem } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { receiptNumberOf } from './inbound-cells';

export interface InboundRowHandlers {
  /** The host decides where a row goes, such as the receiving screen. */
  onOpenRow: (row: InboundBoardRow) => void;
  /** Takes a vehicle in at the gate for the row's expected receipt. Without it a row has no Gate in link. */
  onGateIn?: (expectedReceiptId: string) => void;
  /** Opens the package-label sheet for the row's expected receipt. */
  onPrintLabels?: (expectedReceiptId: string) => void;
  /** Opens the gate pass sheet for the row's expected receipt. */
  onOpenGatePass?: (expectedReceiptId: string) => void;
  /** Starts the next part of a delivery received in part. Without it the row only opens. */
  onReceiveRest?: (expectedReceiptId: string) => void;
  /** Closes what is still expected of a delivery received in part. */
  onCloseRest?: (expectedReceiptId: string) => void;
}

interface RowLink {
  labelKey: MessageKey;
  onClick: () => void;
}

/** What the row's main link does, from where the delivery is. Null when the host offers no way. */
function rowLinkOf(row: InboundBoardRow, handlers: InboundRowHandlers): RowLink | null {
  const open = () => {
    handlers.onOpenRow(row);
  };
  const viewLink: RowLink = { labelKey: 'purchasing.row.action.view', onClick: open };
  if (row.stage === 'confirmed') {
    return viewLink;
  }
  const receiptId = row.expectedReceiptId;
  if (row.stage === 'part_received') {
    return partReceivedLink(receiptId, handlers.onReceiveRest) ?? viewLink;
  }
  if (row.stage === 'in_review') {
    return { labelKey: 'purchasing.row.action.resolve', onClick: open };
  }
  if (row.stage === 'unloading' || row.arrivedAt !== null) {
    return { labelKey: 'purchasing.row.action.open', onClick: open };
  }
  const { onGateIn } = handlers;
  if (row.stage !== 'expected' || onGateIn === undefined || receiptId === null) {
    return null;
  }
  return {
    labelKey: 'purchasing.row.action.gateIn',
    onClick: () => {
      onGateIn(receiptId);
    },
  };
}

function partReceivedLink(
  receiptId: string | null,
  onReceiveRest: InboundRowHandlers['onReceiveRest'],
): RowLink | null {
  if (receiptId === null || onReceiveRest === undefined) {
    return null;
  }
  return {
    labelKey: 'purchasing.row.action.receiveRest',
    onClick: () => {
      onReceiveRest(receiptId);
    },
  };
}

function rowMenuItems(
  row: InboundBoardRow,
  handlers: InboundRowHandlers,
  labels: { printLabels: string; gatePass: string; closeRest: string; gateIn: string },
): readonly RowMenuItem[] {
  const receiptId = row.expectedReceiptId;
  if (receiptId === null) {
    return [];
  }
  const { onPrintLabels, onOpenGatePass, onCloseRest, onGateIn } = handlers;
  const isPartReceived = row.stage === 'part_received';
  return [
    isPartReceived &&
      onGateIn && {
        key: 'gate-in',
        label: labels.gateIn,
        onClick: () => {
          onGateIn(receiptId);
        },
      },
    isPartReceived &&
      onCloseRest && {
        key: 'close-rest',
        label: labels.closeRest,
        onClick: () => {
          onCloseRest(receiptId);
        },
      },
    onPrintLabels && {
      key: 'print-labels',
      label: labels.printLabels,
      onClick: () => {
        onPrintLabels(receiptId);
      },
    },
    onOpenGatePass && {
      key: 'gate-pass',
      label: labels.gatePass,
      onClick: () => {
        onOpenGatePass(receiptId);
      },
    },
  ].filter((item) => item !== undefined && item !== false);
}

/**
 * The row's main link (Gate in, Open, Resolve, Receive the rest or View) and its menu (Print labels,
 * Gate pass and, once a part is received, Gate in for the returning vehicle and Close the rest).
 */
export function InboundRowAction({
  row,
  handlers,
}: {
  row: InboundBoardRow;
  handlers: InboundRowHandlers;
}) {
  const t = useMessages();
  const receiptNumber = receiptNumberOf(row, t);
  const link = rowLinkOf(row, handlers);
  return (
    <>
      {link ? (
        <Button
          kind="link"
          size="small"
          aria-label={`${t(link.labelKey)} ${receiptNumber}`}
          onClick={link.onClick}
        >
          {t(link.labelKey)}
        </Button>
      ) : null}
      <RowMenu
        label={`${t('purchasing.labels.rowActions')} ${receiptNumber}`}
        items={rowMenuItems(row, handlers, {
          printLabels: t('purchasing.labels.print'),
          gatePass: t('purchasing.gatePass.open'),
          closeRest: t('purchasing.row.action.closeRest'),
          gateIn: t('purchasing.row.action.gateIn'),
        })}
      />
    </>
  );
}
