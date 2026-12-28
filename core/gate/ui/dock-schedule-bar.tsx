import type { CSSProperties } from 'react';
import type { DockSchedule, DockSlot } from '@loomtiq/contracts';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { MINUTES_PER_HOUR, type DockScheduleBar } from './dock-schedule-bars';
import { isBranchToday } from './is-branch-today';

export type DoorNames = DockSchedule['doors'][number]['dockDoor'];
type SlotBar = Extract<DockScheduleBar, { kind: 'slot' }>;

const barStyle: CSSProperties = {
  display: 'block',
  boxSizing: 'border-box',
  width: '100%',
  height: '100%',
  padding: '6px 8px',
  font: 'inherit',
  textAlign: 'start',
  overflowWrap: 'anywhere',
  borderWidth: 1,
  borderStyle: 'solid',
  borderRadius: 6,
};

const vehicleStyle: CSSProperties = {
  background: 'var(--lq-tone-blue-soft)',
  color: 'var(--lq-tone-blue-strong)',
  borderColor: 'var(--lq-tone-blue-strong)',
};

const bookedStyle: CSSProperties = {
  background: 'var(--lq-muted)',
  color: 'var(--lq-text-secondary)',
  borderColor: 'var(--lq-control-border)',
};

const lateStyle: CSSProperties = {
  background: 'var(--lq-tone-amber-soft)',
  color: 'var(--lq-tone-amber-strong)',
  borderColor: 'var(--lq-tone-amber-strong)',
};

/** What a bar needs to know from the page and the schedule. */
export interface BarContext {
  /** When the schedule was read. */
  readAt: Date;
  unloadingReceiptIds: readonly string[];
  /** The doors of the schedule come along, as a slot may be moved to another one. */
  onOpenSlot: (slot: DockSlot, doors: readonly DoorNames[]) => void;
  doors: readonly DoorNames[];
}

export function doorName({ code, name }: DoorNames): string {
  return `${code} ${name}`;
}

function receiptNumbers(receipts: DockSlot['expectedReceipts']): string {
  return receipts.map((receipt) => receipt.number).join(', ');
}

function useSlotState({ late, lateMinutes }: SlotBar): string {
  const t = useMessages();
  if (!late) return t('gate.schedule.booked');
  // In the first minute the server says 0, and "Late 0 min" says nothing more.
  if (!lateMinutes) return t('gate.schedule.late');
  const hours = Math.floor(lateMinutes / MINUTES_PER_HOUR);
  const minutes = lateMinutes % MINUTES_PER_HOUR;
  if (hours === 0) return t('gate.schedule.lateMinutes', { minutes });
  return minutes === 0
    ? t('gate.schedule.lateHours', { hours })
    : t('gate.schedule.lateHoursMinutes', { hours, minutes });
}

function barColours(bar: DockScheduleBar): CSSProperties {
  if (bar.kind === 'vehicle') return vehicleStyle;
  return bar.late ? lateStyle : bookedStyle;
}

function SlotWords({ bar }: { bar: SlotBar }) {
  const t = useMessages();
  const state = useSlotState(bar);
  return (
    <>
      <strong>
        {state} · {receiptNumbers(bar.slot.expectedReceipts)}
      </strong>
      <br />
      {t('gate.schedule.times', { start: bar.startTime, end: bar.endTime })}
    </>
  );
}

function VehicleWords(props: {
  vehicle: Extract<DockScheduleBar, { kind: 'vehicle' }>['vehicle'];
  context: BarContext;
}) {
  const { vehicleRef, expectedReceipts, assignedAt } = props.vehicle;
  const { readAt, unloadingReceiptIds } = props.context;
  const t = useMessages();
  const clock = useBranchClock();
  const isUnloading = expectedReceipts.some(({ id }) => unloadingReceiptIds.includes(id));
  const since = isBranchToday(assignedAt, readAt, clock.timeZone)
    ? clock.formatTime(assignedAt)
    : clock.formatDateTime(assignedAt);
  return (
    <>
      <strong>
        {t(isUnloading ? 'gate.schedule.unloading' : 'gate.schedule.onDoor')} · {vehicleRef}
      </strong>
      <br />
      {receiptNumbers(expectedReceipts)} · {t('gate.schedule.since', { time: since })}
    </>
  );
}

interface ScheduleBarProps {
  door: DoorNames;
  bar: DockScheduleBar;
  context: BarContext;
}

/** One bar with all its words. A slot is a button that opens it. */
export function ScheduleBar({ door, bar, context }: ScheduleBarProps) {
  const style = { ...barStyle, ...barColours(bar) };
  const doorWords = <span className="lq-sr-only">{doorName(door)}:</span>;
  if (bar.kind === 'vehicle') {
    return (
      <div style={style}>
        {doorWords} <VehicleWords vehicle={bar.vehicle} context={context} />
      </div>
    );
  }
  return (
    <button
      type="button"
      style={{ ...style, cursor: 'pointer' }}
      onClick={() => context.onOpenSlot(bar.slot, context.doors)}
    >
      {doorWords} <SlotWords bar={bar} />
    </button>
  );
}
