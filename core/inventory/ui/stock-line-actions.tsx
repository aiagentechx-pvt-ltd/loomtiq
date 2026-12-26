import { Button, DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StockLabelPrintAction } from './stock-label-print-job';
import type { ChosenStock } from './stock-change-commands';
import {
  holdOffer,
  moveOffer,
  type ActionOffer,
  type StockLineActionSetup,
} from './stock-line-offers';

function ActionButton({ offer }: { offer: ActionOffer }) {
  const t = useMessages();
  return 'onPress' in offer ? (
    <Button onClick={offer.onPress}>{t(offer.labelKey)}</Button>
  ) : (
    <DisabledReason reason={t(offer.offReasonKey)}>{t(offer.labelKey)}</DisabledReason>
  );
}

export interface StockLineActionsProps {
  stock: ChosenStock;
  /** Changes the stock; without it Move and Put on hold say what access they need. */
  setup?: StockLineActionSetup;
  printAction?: StockLabelPrintAction;
}

/**
 * The four actions the mockup draws on a stock line. One that cannot run is turned off and shows
 * why, so the slot is visible and not missing; adjusting waits for approvals. When the
 * host gives a print action it takes the place of the turned-off Reprint: it is asked for the
 * line's handling unit (kind `unit_face`) and for its place (kind `bin`).
 */
export function StockLineActions({ stock, setup, printAction }: StockLineActionsProps) {
  const t = useMessages();
  const { line } = stock;
  return (
    <div className="lq-actions">
      <ActionButton offer={moveOffer(stock, setup)} />
      <ActionButton offer={holdOffer(stock, setup)} />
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
