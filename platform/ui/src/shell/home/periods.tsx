import type { MessageKey } from '../../i18n/en';
import { useMessages } from '../../provider/use-ui';
import { IconCalendar } from '../glyphs';
import { WidgetSkeleton } from './widget-frame';

export interface PeriodRow {
  id: string;
  /** The period's name, such as `Apr 2026`. */
  label: string;
  status: 'open' | 'soft_closed' | 'closed';
}

export interface PeriodsBodyProps {
  /** The held year's periods to show, in date order. `undefined` while reading. */
  periods: readonly PeriodRow[] | undefined;
  /** The period being worked in, marked "Current". */
  currentId?: string | null;
}

const statusKeys: Readonly<Record<PeriodRow['status'], MessageKey>> = {
  open: 'shell.home.periods.open',
  soft_closed: 'shell.home.periods.softClosed',
  closed: 'shell.home.periods.closed',
};

/** The held year's periods and their state, as My Home's list rows; the widget frame supplies the card. */
export function PeriodsBody({ periods, currentId = null }: PeriodsBodyProps) {
  const t = useMessages();
  if (periods === undefined) {
    return <WidgetSkeleton inset />;
  }
  if (periods.length === 0) {
    return (
      <div className="lq-home-rows-empty">
        <strong>{t('shell.home.periods.empty')}</strong>
      </div>
    );
  }
  return (
    <ul className="lq-home-rows">
      {periods.map((period) => {
        const current = period.id === currentId;
        return (
          <li
            key={period.id}
            className="lq-home-row"
            {...(current ? { 'aria-current': 'date' as const } : {})}
          >
            <span className="lq-home-row-icon" aria-hidden="true">
              <IconCalendar />
            </span>
            <span className="lq-home-row-text">
              <strong>{period.label}</strong>{' '}
              <span className="lq-home-row-detail">{t(statusKeys[period.status])}</span>
            </span>
            {current ? (
              <span className="lq-home-row-when">{t('shell.home.periods.current')}</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
