import { supplierQualityMonths } from '@loomtiq/contracts';
import {
  Button,
  DisabledReason,
  downloadFile,
  ReportFilterField,
  ReportFilters,
  Select,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { supplierQualityCsv } from './supplier-quality-export';
import { periodText } from './supplier-quality-figures';
import type { SupplierQualityReport } from './use-supplier-quality';

const ALL_SUPPLIERS = 'all';

function PeriodField({ report }: { report: SupplierQualityReport }) {
  const t = useMessages();
  return (
    <ReportFilterField labelKey="quality.mis.period">
      <Select
        aria-label={t('quality.mis.period')}
        value={String(report.months)}
        options={supplierQualityMonths.map((months) => ({
          value: String(months),
          label: periodText(t, months),
        }))}
        onChange={(months) => {
          report.onMonthsChange(Number(months));
        }}
      />
    </ReportFilterField>
  );
}

function SupplierField({ report }: { report: SupplierQualityReport }) {
  const t = useMessages();
  const { read } = report.suppliers;
  const suppliers = read.kind === 'ready' ? read.value.suppliers : [];
  const options = suppliers.map(({ supplier }) => ({ value: supplier.id, label: supplier.name }));
  const chosenId = report.supplierId;
  // A supplier from the address, or of a longer period, can be without a lot here.
  const missing =
    chosenId === undefined || options.some(({ value }) => value === chosenId)
      ? []
      : [{ value: chosenId, label: t('quality.mis.supplier.noLots') }];
  return (
    <ReportFilterField labelKey="quality.mis.supplier">
      <Select
        aria-label={t('quality.mis.supplier')}
        value={chosenId ?? ALL_SUPPLIERS}
        disabled={read.kind !== 'ready'}
        options={[
          { value: ALL_SUPPLIERS, label: t('quality.mis.supplier.all') },
          ...options,
          ...missing,
        ]}
        onChange={(supplierId) => {
          report.onSupplierChange(supplierId === ALL_SUPPLIERS ? undefined : supplierId);
        }}
      />
    </ReportFilterField>
  );
}

export interface SupplierQualityActionsProps {
  report: SupplierQualityReport;
  branchName: string;
  /** The day the figures are of, which also names the file. */
  businessDate: string;
}

/** The page header: the filters, the export of what the page shows, and what the mockup has that waits. */
export function SupplierQualityActions({
  report,
  branchName,
  businessDate,
}: SupplierQualityActionsProps) {
  const t = useMessages();
  const saveFigures = () => {
    downloadFile({
      fileName: `supplier-quality-${businessDate}.csv`,
      contentType: 'text/csv;charset=utf-8',
      text: supplierQualityCsv(t, { branchName, businessDate, report }),
    });
  };
  return (
    <ReportFilters actions={[]}>
      <PeriodField report={report} />
      <SupplierField report={report} />
      <DisabledReason reason={t('quality.mis.customer.reason')}>
        {t('quality.mis.customer')}
      </DisabledReason>
      <DisabledReason reason={t('quality.mis.material.reason')}>
        {t('quality.mis.material')}
      </DisabledReason>
      <DisabledReason reason={t('quality.mis.share.reason')}>
        {t('quality.mis.share')}
      </DisabledReason>
      {/* Not one of the bar's own actions: those cannot be turned off. */}
      <Button disabled={!report.isComplete} onClick={saveFigures}>
        {t('quality.mis.export')}
      </Button>
    </ReportFilters>
  );
}
