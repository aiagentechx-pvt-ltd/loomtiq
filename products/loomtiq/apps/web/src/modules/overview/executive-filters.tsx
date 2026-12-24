import { reportPeriods, type ReportPeriod } from '@loomtiq/contracts';
import { Button, ReportFilterField, ReportFilters, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

interface ExecutiveFiltersProps {
  /** Left out when no measure on the page covers a period. */
  period?: ReportPeriod;
  onPeriodChange: (period: ReportPeriod) => void;
  /** False while a tile or card still loads: the file would miss it. */
  canExport: boolean;
  onExport: () => void;
}

/** The period of the measures that cover one, and the export of what the page shows. */
export function ExecutiveFilters({
  period,
  onPeriodChange,
  canExport,
  onExport,
}: ExecutiveFiltersProps) {
  const t = useMessages();
  return (
    <ReportFilters actions={[]}>
      {period === undefined ? null : (
        <ReportFilterField labelKey="overview.executive.period">
          <Select<ReportPeriod>
            aria-label={t('overview.executive.period')}
            variant="filled"
            value={period}
            options={reportPeriods.map((value) => ({
              value,
              label: t(`overview.executive.period.${value}`),
            }))}
            onChange={onPeriodChange}
          />
        </ReportFilterField>
      )}
      {/* Not one of the bar's own actions: those cannot be turned off. */}
      <Button disabled={!canExport} onClick={onExport}>
        {t('overview.executive.export')}
      </Button>
    </ReportFilters>
  );
}
