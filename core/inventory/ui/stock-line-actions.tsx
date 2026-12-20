import { DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/**
 * The four actions the mockup draws on a stock line, all turned off: none is built yet.
 * Each shows why, so the slot is visible and not missing.
 */
export function StockLineActions() {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      <DisabledReason reason={t('inventory.detail.move.reason')}>
        {t('inventory.detail.move')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.detail.hold.reason')}>
        {t('inventory.detail.hold')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.detail.adjust.reason')}>
        {t('inventory.detail.adjust')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.detail.reprint.reason')}>
        {t('inventory.detail.reprint')}
      </DisabledReason>
    </div>
  );
}
