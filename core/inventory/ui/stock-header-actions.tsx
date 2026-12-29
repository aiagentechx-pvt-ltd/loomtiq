import { useState } from 'react';
import type { StockStateLabel } from '@loomtiq/contracts';
import { Button, DisabledReason, downloadFile, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { SavedStockViews, type SavedStockViewsSetup } from './saved-stock-views';
import type { StateLabels } from './state-chip';
import { readStockForExport, stockExportCsv, stockExportLimit } from './stock-export';
import type { StockFilterValues } from './stock-filters';

export interface StockHeaderActionsProps {
  api: Pick<InventoryReadApi, 'stock' | 'stockStateLabels'>;
  /** The host's views. Without them Save view stays off and the views menu is not drawn. */
  savedViews?: SavedStockViewsSetup;
  /** The filters the page is showing. */
  filters: StockFilterValues;
  /** Puts a chosen view's filters and grouping back on the page. */
  onApply: (filters: StockFilterValues) => void;
}

function labelsOf(states: readonly StockStateLabel[]): StateLabels {
  return new Map(states.map((state) => [state.key, state]));
}

/**
 * The header actions of the mockup. Save view and the views menu work when the host gives views.
 * Export writes every line that matches the current filters.
 */
export function StockHeaderActions({ api, savedViews, filters, onApply }: StockHeaderActionsProps) {
  const t = useMessages();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const exportLines = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const read = await readStockForExport(api, filters);
      if (read.kind === 'overLimit') {
        setMessage(
          t('inventory.stock.export.limit', {
            limit: stockExportLimit.toLocaleString('en-US'),
          }),
        );
        return;
      }
      const labels = labelsOf((await api.stockStateLabels()).states);
      downloadFile({
        fileName: 'stock.csv',
        contentType: 'text/csv;charset=utf-8',
        text: stockExportCsv(t, read.lines, labels),
      });
    } catch {
      setMessage(t('inventory.stock.export.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lq-page-actions">
      {savedViews === undefined ? (
        <DisabledReason reason={t('inventory.stock.saveView.reason')}>
          {t('inventory.stock.saveView')}
        </DisabledReason>
      ) : (
        <SavedStockViews savedViews={savedViews} filters={filters} onApply={onApply} />
      )}
      <Button busy={busy} onClick={() => void exportLines()}>
        {t('inventory.stock.export')}
      </Button>
      {message === null ? null : <InlineAlert tone="error" title={message} />}
    </div>
  );
}
