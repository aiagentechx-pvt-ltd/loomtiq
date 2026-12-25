import { stockAwaitsQuality, type MoveAction } from './move-action';
import { Button, DisabledReason } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { StockLabelPrintAction } from './stock-label-print-job';
import type { StockToMove } from './use-move-stock';

/** Why the stock cannot be moved from here now, or null when it can. */
function moveOffReason(stock: StockToMove, move: MoveAction | undefined): MessageKey | null {
  if (move === undefined) return 'inventory.detail.move.reason.access';
  if (move.isUnanswered) return 'inventory.detail.move.reason.unanswered';
  return stockAwaitsQuality(stock) ? 'inventory.detail.move.reason.quality' : null;
}

function MoveButton({ stock, move }: { stock: StockToMove; move: MoveAction | undefined }) {
  const t = useMessages();
  const offReason = moveOffReason(stock, move);
  return offReason === null ? (
    <Button onClick={() => move?.onStart(stock)}>{t('inventory.detail.move')}</Button>
  ) : (
    <DisabledReason reason={t(offReason)}>{t('inventory.detail.move')}</DisabledReason>
  );
}

export interface StockLineActionsProps {
  stock: StockToMove;
  /** Moves the line; without it Move says what access it needs. */
  move?: MoveAction;
  printAction?: StockLabelPrintAction;
}

/**
 * The four actions the mockup draws on a stock line. One that cannot run is turned off and shows
 * why, so the slot is visible and not missing; holding and adjusting are not built yet. When the host gives a print action it
 * takes the place of the turned-off Reprint: it is asked for the line's handling unit (kind
 * `unit_face`) and for its place (kind `bin`).
 */
export function StockLineActions({ stock, move, printAction }: StockLineActionsProps) {
  const t = useMessages();
  const { line } = stock;
  return (
    <div className="lq-actions">
      <MoveButton stock={stock} move={move} />
      <DisabledReason reason={t('inventory.detail.hold.reason')}>
        {t('inventory.detail.hold')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.detail.adjust.reason')}>
        {t('inventory.detail.adjust')}
      </DisabledReason>
      {printAction === undefined ? (
        <DisabledReason reason={t('inventory.detail.reprint.reason')}>
          {t('inventory.detail.reprint')}
        </DisabledReason>
      ) : (
        <>
          {line.handlingUnit === null
            ? null
            : printAction({ subjectIds: [line.handlingUnit.id], kind: 'unit_face' })}
          {printAction({ subjectIds: [line.location.id], kind: 'bin' })}
        </>
      )}
    </div>
  );
}
