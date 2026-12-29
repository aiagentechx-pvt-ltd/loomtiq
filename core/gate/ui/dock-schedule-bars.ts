import type { DockSchedule, DockSlot } from '@loomtiq/contracts';

type DoorSchedule = DockSchedule['doors'][number];
type VehicleOnDoor = NonNullable<DoorSchedule['vehicleOnDoor']>;

export const MINUTES_PER_HOUR = 60;
export const HOURS_SHOWN = 10;
export const MINUTES_SHOWN = HOURS_SHOWN * MINUTES_PER_HOUR;
/** A shorter window is drawn this long, so that its words can be read. The bar states its real times. */
const SHORTEST_BAR_MINUTES = 60;

/** Two `HH:MM` times of the schedule's date at the branch. */
interface PlainWindow {
  startTime: string;
  endTime: string;
}

interface VehicleBar extends PlainWindow {
  kind: 'vehicle';
  key: string;
  vehicle: VehicleOnDoor;
}

interface SlotBar extends PlainWindow {
  kind: 'slot';
  key: string;
  slot: DockSlot;
  late: boolean;
  lateMinutes: number | null;
}

export type DockScheduleBar = VehicleBar | SlotBar;

/** Minutes from the first hour shown. */
export interface BarPosition {
  startMinute: number;
  minutes: number;
}

/** A full hour as `HH:MM`. */
export function hourText(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

function minuteOfDay(plainTime: string): number {
  const [hours = '0', minutes = '0'] = plainTime.split(':');
  return Number(hours) * MINUTES_PER_HOUR + Number(minutes);
}

/** Where a window lies in the hours shown, cut at their edges. Null when it is wholly outside. */
export function barPosition(window: PlainWindow, firstHour: number): BarPosition | null {
  const windowStart = minuteOfDay(window.startTime) - firstHour * MINUTES_PER_HOUR;
  // A vehicle that came this minute has a start and an end that are the same.
  const windowEnd = Math.max(
    minuteOfDay(window.endTime) - firstHour * MINUTES_PER_HOUR,
    windowStart + 1,
  );
  if (windowEnd <= 0 || windowStart >= MINUTES_SHOWN) {
    return null;
  }
  const start = Math.max(windowStart, 0);
  const minutes = Math.max(Math.min(windowEnd, MINUTES_SHOWN) - start, SHORTEST_BAR_MINUTES);
  return { startMinute: Math.min(start, MINUTES_SHOWN - minutes), minutes };
}

/** The bars of a door: the vehicle on it, when the schedule is today's, and its booked slots. */
export function barsOfDoor(
  door: DoorSchedule,
  vehicleWindow: ((vehicle: VehicleOnDoor) => PlainWindow) | null,
): DockScheduleBar[] {
  const slotBars = door.slots.map(({ slot, late, lateMinutes }): DockScheduleBar => ({
    kind: 'slot',
    key: slot.id,
    startTime: slot.startTime,
    endTime: slot.endTime,
    slot,
    late,
    lateMinutes,
  }));
  const vehicle = door.vehicleOnDoor;
  if (!vehicle || !vehicleWindow) {
    return slotBars;
  }
  return [
    { kind: 'vehicle', key: vehicle.gateVisitId, ...vehicleWindow(vehicle), vehicle },
    ...slotBars,
  ];
}
