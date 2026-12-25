import type { CountAccuracy } from '@loomtiq/contracts';
import { EmptyState, TrendChart } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { monthAccuracies, monthText, type MonthAccuracy } from './stock-health-figures';
import { HealthCard } from './stock-health-card';
import type { HealthPart } from './use-stock-health';

const MONTH_SEPARATOR = ' · ';

/** The exact figures under the columns, because columns of 96 and 98 percent look alike. */
function MonthFigures({ months }: { months: readonly MonthAccuracy[] }) {
  const t = useMessages();
  const figures = months.map(({ monthStartsOn, percent }) =>
    percent === null
      ? t('inventory.mis.accuracy.noCount', { month: monthText(monthStartsOn) })
      : t('inventory.mis.accuracy.month', { month: monthText(monthStartsOn), figure: percent }),
  );
  return <p className="lq-section-note">{figures.join(MONTH_SEPARATOR)}</p>;
}

/** The share of counted lines that matched the record, month by month. */
export function CountAccuracyCard({ part }: { part: HealthPart<CountAccuracy | null> }) {
  const t = useMessages();
  return (
    <HealthCard
      titleKey="inventory.mis.accuracy.title"
      errorKey="inventory.mis.accuracy.error"
      headerEnd={t('inventory.mis.accuracy.scope')}
      part={part}
    >
      {(accuracy) => {
        const months = accuracy === null ? [] : monthAccuracies(accuracy);
        if (months.every(({ percent }) => percent === null)) {
          return <EmptyState kind="nothing-yet" titleKey="inventory.mis.accuracy.empty" compact />;
        }
        return (
          <>
            <TrendChart
              name={t('inventory.mis.accuracy.title')}
              kind="columns"
              categories={months.map(({ monthStartsOn }) => monthText(monthStartsOn))}
              series={[
                {
                  label: t('inventory.mis.accuracy.percent'),
                  values: months.map(({ percent }) => percent),
                },
              ]}
            />
            <MonthFigures months={months} />
          </>
        );
      }}
    </HealthCard>
  );
}
