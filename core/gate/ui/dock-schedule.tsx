import type { CSSProperties } from 'react';
import type { DockSchedule as Schedule } from '@loomtiq/contracts';
import {
  branchPlainDate,
  ChartLegend,
  EmptyState,
  ErrorState,
  formatPlainDate,
  LoadingState,
  SectionCard,
  Stack,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import {
  barPosition,
  barsOfDoor,
  HOURS_SHOWN,
  hourText,
  type DockScheduleBar,
} from './dock-schedule-bars';
import { ScheduleBar, type BarContext, type DoorNames } from './dock-schedule-bar';
import { DockScheduleRow, ScheduleHours } from './dock-schedule-row';
import type { GateApi } from './gate-api';
import { useDockSchedule } from './use-dock-schedule';

const DEFAULT_FIRST_HOUR = 7;
const START_OF_DAY = '00:00';
const BAR_FONT_SIZE = 12;
/** Below this width the grid scrolls, so that an hour stays wide enough to read. */
const GRID_MIN_WIDTH = 820;

const doorListStyle: CSSProperties = {
  display: 'grid',
  gap: 8,
  margin: 0,
  padding: 0,
  listStyle: 'none',
};

const scrollerStyle: CSSProperties = {
  overflowX: 'auto',
  // The text for screen readers stays inside the scroller, so that it cannot widen the page.
  position: 'relative',
  // Leaves room for the focus ring of a bar at the edge.
  padding: 4,
  fontSize: BAR_FONT_SIZE,
};

export interface DockScheduleProps {
  api: Pick<GateApi, 'dockSchedule'>;
  /** The date shown, `YYYY-MM-DD` at the branch. */
  slotDate: string;
  /** Without it no door offers to book a slot. */
  canBook: boolean;
  onBook: (door: DoorNames, doors: readonly DoorNames[]) => void;
  onOpenSlot: BarContext['onOpenSlot'];
  /** The first of the ten hours shown. */
  firstHour?: number;
  /** The expected receipts that are being unloaded. Gate does not know them, so the page says. */
  unloadingReceiptIds?: readonly string[];
  /** Another number after a slot was written, so that the schedule is read again. */
  revision?: number;
}

function Legend() {
  const t = useMessages();
  return (
    <ChartLegend
      items={[
        { label: t('gate.schedule.onDoor'), swatch: { tone: 'blue', fill: 'soft' } },
        { label: t('gate.schedule.booked'), swatch: { tone: 'neutral', fill: 'soft' } },
        { label: t('gate.schedule.lateArrival'), swatch: { tone: 'amber', fill: 'soft' } },
      ]}
    />
  );
}

/** When the server read the schedule, or now while that is not known. */
function readAtOf(schedule: Schedule | null): Date {
  return schedule?.asOf ? new Date(schedule.asOf) : new Date();
}

/** The bars of each door. The vehicle on a door is there now, so another date does not show it. */
function useDoorBars(schedule: Schedule, readAt: Date) {
  const { timeZone, formatTime } = useBranchClock();
  const isToday = branchPlainDate(readAt, timeZone) === schedule.slotDate;
  return schedule.doors.map((door) => ({
    door: door.dockDoor,
    bars: barsOfDoor(
      door,
      isToday
        ? ({ assignedAt }) => ({
            startTime:
              branchPlainDate(assignedAt, timeZone) < schedule.slotDate
                ? START_OF_DAY
                : formatTime(assignedAt),
            endTime: formatTime(readAt),
          })
        : null,
    ),
  }));
}

interface OutsideBarsProps {
  bars: readonly { door: DoorNames; bar: DockScheduleBar }[];
  firstHour: number;
  context: BarContext;
}

/** What lies outside the hours of the grid, so that none is hidden. */
function OutsideBars({ bars, firstHour, context }: OutsideBarsProps) {
  const t = useMessages();
  if (bars.length === 0) return null;
  const hours = { start: hourText(firstHour), end: hourText(firstHour + HOURS_SHOWN) };
  return (
    <div style={{ fontSize: BAR_FONT_SIZE }}>
      <p>{t('gate.schedule.outside', hours)}</p>
      <ul role="list" style={doorListStyle}>
        {bars.map(({ door, bar }) => (
          <li key={bar.key} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {/* The bar itself says the door to a screen reader. */}
            <strong aria-hidden="true">{door.code}</strong>
            <div>
              <ScheduleBar door={door} bar={bar} context={context} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ScheduleGridProps {
  schedule: Schedule;
  firstHour: number;
  unloadingReceiptIds: readonly string[];
  onOpenSlot: BarContext['onOpenSlot'];
  onBook: DockScheduleProps['onBook'] | undefined;
}

/** A row for each door over the ten hours, and after them the bars that lie outside those hours. */
function ScheduleGrid(props: ScheduleGridProps) {
  const { schedule, firstHour, unloadingReceiptIds, onOpenSlot, onBook } = props;
  const t = useMessages();
  const readAt = readAtOf(schedule);
  const rows = useDoorBars(schedule, readAt);
  const doors = schedule.doors.map((door) => door.dockDoor);
  const context: BarContext = { readAt, unloadingReceiptIds, onOpenSlot, doors };
  const outside = rows.flatMap(({ door, bars }) =>
    bars.filter((bar) => barPosition(bar, firstHour) === null).map((bar) => ({ door, bar })),
  );
  return (
    <Stack>
      <div
        role="group"
        aria-label={t('gate.schedule.doors')}
        // The grid scrolls sideways on a narrow page, so the keyboard must reach it.
        tabIndex={0}
        style={scrollerStyle}
      >
        <div style={{ minWidth: GRID_MIN_WIDTH }}>
          <ScheduleHours firstHour={firstHour} />
          <ul role="list" style={doorListStyle}>
            {rows.map(({ door, bars }) => (
              <DockScheduleRow
                key={door.id}
                door={door}
                bars={bars}
                firstHour={firstHour}
                context={context}
                onBook={onBook ? () => onBook(door, doors) : undefined}
              />
            ))}
          </ul>
        </div>
      </div>
      <OutsideBars bars={outside} firstHour={firstHour} context={context} />
    </Stack>
  );
}

const noReceipts: readonly string[] = [];

/** The doors of the branch on one date: what is on them, what is booked and what is late. */
export function DockSchedule({
  api,
  slotDate,
  canBook,
  onBook,
  onOpenSlot,
  firstHour = DEFAULT_FIRST_HOUR,
  unloadingReceiptIds = noReceipts,
  revision = 0,
}: DockScheduleProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const { state, retry } = useDockSchedule({ api, slotDate, revision });
  // The server's clock once it answered, as the vehicles are shown by that one too.
  const readAt = readAtOf(state.kind === 'ready' ? state.schedule : null);
  const isToday = branchPlainDate(readAt, timeZone) === slotDate;
  return (
    <SectionCard
      title={
        isToday
          ? t('gate.schedule.titleToday')
          : t('gate.schedule.title', { date: formatPlainDate(slotDate) })
      }
      headerEnd={<Legend />}
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="gate.schedule.loadFailed" onRetry={retry} />
      ) : null}
      {state.kind === 'ready' && state.schedule.doors.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="gate.dock.none" />
      ) : null}
      {state.kind === 'ready' && state.schedule.doors.length > 0 ? (
        <ScheduleGrid
          schedule={state.schedule}
          firstHour={firstHour}
          unloadingReceiptIds={unloadingReceiptIds}
          onOpenSlot={onOpenSlot}
          onBook={canBook ? onBook : undefined}
        />
      ) : null}
    </SectionCard>
  );
}
