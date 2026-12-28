import type { CSSProperties } from 'react';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { doorName, ScheduleBar, type BarContext, type DoorNames } from './dock-schedule-bar';
import {
  barPosition,
  HOURS_SHOWN,
  hourText,
  MINUTES_SHOWN,
  type BarPosition,
  type DockScheduleBar,
} from './dock-schedule-bars';

/** A column for each minute, so that a bar lies exactly where its times are. */
const minuteColumns = `repeat(${MINUTES_SHOWN}, minmax(0, 1fr))`;
const rowColumns = '112px minmax(0, 1fr)';

const trackStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: minuteColumns,
  // Two bars at the same time go under each other, and a later bar goes up again.
  gridAutoFlow: 'row dense',
  rowGap: 4,
  margin: 0,
  padding: 0,
  listStyle: 'none',
};

function columnsOf({ startMinute, minutes }: BarPosition): string {
  return `${startMinute + 1} / span ${minutes}`;
}

interface DoorTrackProps {
  door: DoorNames;
  bars: readonly DockScheduleBar[];
  firstHour: number;
  context: BarContext;
}

/** The bars of a door over the hours, or that the door is free. */
function DoorTrack({ door, bars, firstHour, context }: DoorTrackProps) {
  const t = useMessages();
  const placed = bars.flatMap((bar) => {
    const position = barPosition(bar, firstHour);
    return position ? [{ bar, position }] : [];
  });
  if (placed.length === 0) {
    return <span>{t(bars.length === 0 ? 'gate.schedule.free' : 'gate.schedule.onlyOutside')}</span>;
  }
  return (
    <ul role="list" aria-label={doorName(door)} style={trackStyle}>
      {placed.map(({ bar, position }) => (
        <li key={bar.key} style={{ gridColumn: columnsOf(position) }}>
          <ScheduleBar door={door} bar={bar} context={context} />
        </li>
      ))}
    </ul>
  );
}

interface DockScheduleRowProps extends DoorTrackProps {
  /** Without it no slot can be booked. */
  onBook?: (door: DoorNames) => void;
}

/** A door with its bars over the hours. A bar outside the hours is not here; the card lists it. */
export function DockScheduleRow({ door, bars, firstHour, context, onBook }: DockScheduleRowProps) {
  const t = useMessages();
  return (
    <li style={{ display: 'grid', gridTemplateColumns: rowColumns, alignItems: 'center' }}>
      <div>
        <strong>{door.code}</strong> {door.name}
        {onBook ? (
          <div>
            <Button
              kind="link"
              aria-label={t('gate.schedule.bookOn', { door: doorName(door) })}
              onClick={() => onBook(door)}
            >
              {t('gate.schedule.book')}
            </Button>
          </div>
        ) : null}
      </div>
      <DoorTrack door={door} bars={bars} firstHour={firstHour} context={context} />
    </li>
  );
}

/** The hours over the bars. A screen reader is not given them: each bar says its times. */
export function ScheduleHours({ firstHour }: { firstHour: number }) {
  const hours = Array.from({ length: HOURS_SHOWN }, (_, index) => firstHour + index);
  return (
    <div
      aria-hidden="true"
      className="lq-section-note"
      style={{ display: 'grid', gridTemplateColumns: rowColumns, fontSize: 'inherit' }}
    >
      <span />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${hours.length}, 1fr)` }}>
        {hours.map((hour) => (
          <span key={hour}>{hourText(hour)}</span>
        ))}
      </div>
    </div>
  );
}
