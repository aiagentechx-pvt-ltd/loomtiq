import { Button, DisabledReason, downloadFile, ReportFilters } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { stockHealthCsv } from './stock-health-export';
import type { StockHealth } from './use-stock-health';

export interface StockHealthActionsProps {
  health: StockHealth;
  branchName: string;
  /** The day the figures are of, which also names the file. */
  businessDate: string;
}

/** The page header: the export of what the page shows, and what the mockup has that waits. */
export function StockHealthActions({ health, branchName, businessDate }: StockHealthActionsProps) {
  const t = useMessages();
  const saveFigures = () => {
    downloadFile({
      fileName: `stock-health-${businessDate}.csv`,
      contentType: 'text/csv;charset=utf-8',
      text: stockHealthCsv(t, { branchName, businessDate, health }),
    });
  };
  return (
    <ReportFilters actions={[]}>
      <DisabledReason reason={t('inventory.mis.store.reason')}>
        {t('inventory.mis.store')}
      </DisabledReason>
      <DisabledReason reason={t('inventory.mis.email.reason')}>
        {t('inventory.mis.email')}
      </DisabledReason>
      {/* Not one of the bar's own actions: those cannot be turned off. */}
      <Button disabled={!health.isComplete} onClick={saveFigures}>
        {t('inventory.mis.export')}
      </Button>
    </ReportFilters>
  );
}
