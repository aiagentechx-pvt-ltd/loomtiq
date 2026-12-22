import type { StockLine } from '@loomtiq/contracts';
import { DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StockLabelPrintAction } from './stock-label-print-job';

export interface StockLineActionsProps {
  line: StockLine;
  printAction?: StockLabelPrintAction;
}

/**
 * The four actions the mockup draws on a stock line, all turned off: none is built yet.
 * Each shows why, so the slot is visible and not missing. When the host gives a print action it
 * takes the place of the turned-off Reprint: it is asked for the line's handling unit (kind
 * `unit_face`) and for its place (kind `bin`).
 */
export function StockLineActions({ line, printAction }: StockLineActionsProps) {
  const t = useMessages();
  return (
    <div className="lq-actions">
      <DisabledReason reason={t('inventory.detail.move.reason')}>
        {t('inventory.detail.move')}
      </DisabledReason>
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
