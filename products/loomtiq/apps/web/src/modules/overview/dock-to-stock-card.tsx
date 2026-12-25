import { useCallback } from 'react';
import type { ReceivingMeasures, ReportPeriod } from '@loomtiq/contracts';
import type { PurchasingMeasuresApi } from '@loomtiq/purchasing/ui';
import { EmptyState, formatPlainDate, TrendChart } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { DOCK_TO_STOCK_TARGET_HOURS, dockToStockTargetText } from './dock-to-stock-target';
import { weekRows } from './executive-export-rows';
import { LoadedCard } from './loaded-card';
import { tenthsOfHours, tenthsText } from './measure-text';

/** The weeks are the same whatever period is asked for, so the page's filter does not reach this card. */
const ANY_PERIOD: ReportPeriod = 'last_30_days';

/** Null, a gap in the line, for a week without a receipt to measure. */
function hoursText(medianMinutes: number | null): string | null {
  const tenths = tenthsOfHours(medianMinutes);
  return tenths === null ? null : tenthsText(tenths);
}

export interface DockToStockCardProps {
  api: Pick<PurchasingMeasuresApi, 'receivingMeasures'>;
}

/** The median time from gate-in to available stock, week by week, each week named by its Monday. */
export function DockToStockCard({ api }: DockToStockCardProps) {
  const t = useMessages();
  const load = useCallback(() => api.receivingMeasures(ANY_PERIOD), [api]);
  return (
    <LoadedCard<ReceivingMeasures>
      part="weeks"
      titleKey="overview.executive.trend.title"
      headerEnd={t('overview.executive.trend.scope')}
      load={load}
      rowsOf={(measures) => weekRows(t, measures)}
      errorKey="overview.executive.trend.error"
    >
      {({ weeks }) =>
        weeks.every(({ medianMinutes }) => medianMinutes === null) ? (
          <EmptyState kind="nothing-yet" titleKey="overview.executive.trend.empty" compact />
        ) : (
          <TrendChart
            name={t('overview.executive.trend.title')}
            kind="line"
            lastValue="labelled"
            categories={weeks.map(({ weekStartsOn }) => formatPlainDate(weekStartsOn))}
            series={[
              {
                label: t('overview.executive.trend.hours'),
                values: weeks.map(({ medianMinutes }) => hoursText(medianMinutes)),
              },
            ]}
            target={{ label: dockToStockTargetText(t), value: DOCK_TO_STOCK_TARGET_HOURS }}
          />
        )
      }
    </LoadedCard>
  );
}
