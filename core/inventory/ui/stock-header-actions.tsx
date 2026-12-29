import { DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { SavedStockViews, type SavedStockViewsSetup } from './saved-stock-views';
import type { StockFilterValues } from './stock-filters';

export interface StockHeaderActionsProps {
  /** The host's views. Without them Save view stays off and the views menu is not drawn. */
  savedViews?: SavedStockViewsSetup;
  /** The filters the page is showing. */
  filters: StockFilterValues;
  /** Puts a chosen view's filters and grouping back on the page. */
  onApply: (filters: StockFilterValues) => void;
}

/**
 * The header actions of the mockup. Export stays turned off. Save view and the views menu
 * work when the host gives views.
 */
export function StockHeaderActions({ savedViews, filters, onApply }: StockHeaderActionsProps) {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      {savedViews === undefined ? (
        <DisabledReason reason={t('inventory.stock.saveView.reason')}>
          {t('inventory.stock.saveView')}
        </DisabledReason>
      ) : (
        <SavedStockViews savedViews={savedViews} filters={filters} onApply={onApply} />
      )}
      <DisabledReason reason={t('inventory.stock.export.reason')}>
        {t('inventory.stock.export')}
      </DisabledReason>
    </div>
  );
}
