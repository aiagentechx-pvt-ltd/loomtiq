import type { InboundBoardRow } from '@loomtiq/contracts';
import { Button, RowMenu, type RowMenuItem } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { receiptNumberOf } from './inbound-cells';

export interface InboundRowHandlers {
  onOpenRow: (row: InboundBoardRow) => void;
  /** Takes a vehicle in at the gate for the row's expected receipt. Without it a row has no Gate in link. */
  onGateIn?: (expectedReceiptId: string) => void;
  /** Opens the package-label sheet for the row's expected receipt. */
  onPrintLabels?: (expectedReceiptId: string) => void;
  /** Opens the gate pass sheet for the row's expected receipt. */
  onOpenGatePass?: (expectedReceiptId: string) => void;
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
  if (row.stage === 'confirmed') {
    return { labelKey: 'purchasing.row.action.view', onClick: open };
  }
  if (row.stage === 'in_review') {
    return { labelKey: 'purchasing.row.action.resolve', onClick: open };
  }
  if (row.stage === 'unloading' || row.arrivedAt !== null) {
    return { labelKey: 'purchasing.row.action.open', onClick: open };
  }
  const { onGateIn } = handlers;
  const receiptId = row.expectedReceiptId;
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

function rowMenuItems(
  row: InboundBoardRow,
  handlers: InboundRowHandlers,
  labels: { printLabels: string; gatePass: string },
): readonly RowMenuItem[] {
  const receiptId = row.expectedReceiptId;
  if (receiptId === null) {
    return [];
  }
  const { onPrintLabels, onOpenGatePass } = handlers;
  return [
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
  ].filter((item) => item !== undefined);
}

/** The row's main link (Gate in, Open, Resolve or View) and its menu (Print labels, Gate pass). */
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
        })}
      />
    </>
  );
}
