import { Button, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { decisionOptions } from './review-decision-row-views';
import type { DiscrepancyDisposition } from './review-decision-rows';

/** The bar that gives one decision to every selected discrepancy row. */
export function ReviewApplyBar(props: {
  disposition: DiscrepancyDisposition;
  choices: readonly DiscrepancyDisposition[];
  onDisposition: (disposition: DiscrepancyDisposition) => void;
  /** True once the receipt is confirmed or a save is running: nothing can be changed. */
  locked: boolean;
  /** True when no row is selected. */
  nothingSelected: boolean;
  onApply: () => void;
}) {
  const t = useMessages();
  return (
    <div className="lq-row-actions">
      <span>{t('purchasing.review.apply.label')}</span>
      <Select
        aria-label={t('purchasing.review.apply.bulk')}
        value={props.disposition}
        options={decisionOptions(props.choices, t)}
        width="compact"
        disabled={props.locked}
        onChange={props.onDisposition}
      />
      <Button size="small" disabled={props.locked || props.nothingSelected} onClick={props.onApply}>
        {t('purchasing.review.apply.button')}
      </Button>
    </div>
  );
}
