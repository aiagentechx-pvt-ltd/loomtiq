import { DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/**
 * The two header actions of the mockup, both turned off: saved views and export are not built.
 * Each shows why, so the slot is visible and not missing.
 */
export function StockHeaderActions() {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      <DisabledReason reason={t('inventory.stock.saveView.reason')}>
        {t('inventory.stock.saveView')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.stock.export.reason')}>
        {t('inventory.stock.export')}
      </DisabledReason>
    </div>
  );
}
