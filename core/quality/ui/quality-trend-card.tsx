import type { QualityTrend } from '@loomtiq/contracts';
import { TrendChart } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { averageText, limitText, weekText } from './supplier-quality-figures';
import { QualityCard } from './supplier-quality-card';
import type { SupplierQualityReport } from './use-supplier-quality';

function WeekLine({ trend }: { trend: QualityTrend }) {
  const t = useMessages();
  const { headlineMeasure, limit, weeks } = trend;
  const measureLabel = headlineMeasure?.label ?? t('quality.mis.average');
  return (
    <TrendChart
      name={t('quality.mis.weeks.title', { measure: measureLabel })}
      kind="line"
      categories={weeks.map(({ weekStartsOn }) => weekText(weekStartsOn))}
      series={[
        {
          label: measureLabel,
          values: weeks.map(({ average }) => averageText(average, headlineMeasure)),
        },
      ]}
      target={
        limit === null
          ? undefined
          : {
              label: t('quality.mis.weeks.limit', { limit: limitText(limit) }),
              value: limitText(limit),
            }
      }
      lastValue="labelled"
    />
  );
}

/** The headline figure of the last twelve weeks, against the limit that lots are judged by. */
export function QualityTrendCard({ report: { trend } }: { report: SupplierQualityReport }) {
  const t = useMessages();
  const measure = trend.read.kind === 'ready' ? trend.read.value.headlineMeasure : null;
  return (
    <QualityCard
      title={t('quality.mis.weeks.title', { measure: measure?.label ?? t('quality.mis.average') })}
      headerEnd={t('quality.mis.weeks.scope')}
      errorKey="quality.mis.weeks.error"
      part={trend}
      emptyKeyOf={({ weeks }) =>
        weeks.every(({ average }) => average === null) ? 'quality.mis.weeks.empty' : null
      }
    >
      {(value) => <WeekLine trend={value} />}
    </QualityCard>
  );
}
