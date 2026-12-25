import { reportPeriods, type ReportPeriod } from '@loomtiq/contracts';
import { ReportFilterField, ReportFilters, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

interface PeriodFilterProps {
  period: ReportPeriod;
  onChange: (period: ReportPeriod) => void;
}

/** The period of the measures that cover one. */
export function PeriodFilter({ period, onChange }: PeriodFilterProps) {
  const t = useMessages();
  return (
    <ReportFilters actions={[]}>
      <ReportFilterField labelKey="overview.executive.period">
        <Select<ReportPeriod>
          aria-label={t('overview.executive.period')}
          variant="filled"
          value={period}
          options={reportPeriods.map((value) => ({
            value,
            label: t(`overview.executive.period.${value}`),
          }))}
          onChange={onChange}
        />
      </ReportFilterField>
    </ReportFilters>
  );
}
