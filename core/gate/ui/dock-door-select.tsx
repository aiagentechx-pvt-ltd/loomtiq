import { dockDoorErrors, type DockDoor, type GateVisit } from '@loomtiq/contracts';
import { LookupSelect } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The active doors of the branch as the gate screen uses them. */
export interface GateDoors {
  all: readonly DockDoor[];
  free: readonly DockDoor[];
}

/**
 * The free doors, and the one that a command without a known result names: the vehicle may be on it
 * already, and the next press sends it again.
 */
export function offeredDoors(
  doors: GateDoors,
  heldDoorId: string | undefined,
): readonly DockDoor[] {
  return doors.all.filter((door) => door.id === heldDoorId || doors.free.includes(door));
}

/** The doors without a vehicle. A vehicle in the list on screen may be newer than the doors. */
export function freeDoorsOf(
  doors: readonly DockDoor[],
  visits: readonly GateVisit[],
): readonly DockDoor[] {
  const takenIds = new Set(visits.map((visit) => visit.dockDoor?.id));
  return doors.filter((door) => door.vehicleOnDoor === null && !takenIds.has(door.id));
}

export function useDoorOptions(doors: readonly DockDoor[]) {
  const t = useMessages();
  return doors.map((door) => ({
    value: door.id,
    label: t('gate.dock.free', { code: door.code, name: door.name }),
  }));
}

/** The words of a refusal: a door that was taken after the doors were read is named. */
export function useDoorRefusalWords(doors: readonly DockDoor[]) {
  const t = useMessages();
  return (
    failure: { code: string | null; message: string },
    dockDoorId: string | undefined,
  ): string => {
    const door = doors.find((entry) => entry.id === dockDoorId);
    return door && failure.code === dockDoorErrors.dockDoorOccupied.code
      ? t('gate.dock.taken', { code: door.code })
      : failure.message;
  };
}

/** The door for a vehicle on site. */
export function DockDoorField(props: {
  doors: readonly DockDoor[];
  dockDoorId: string;
  error: string | undefined;
  onChange: (dockDoorId: string) => void;
}) {
  const options = useDoorOptions(props.doors);
  return (
    <LookupSelect
      labelKey="gate.dock.column"
      name="dockDoorId"
      value={props.dockDoorId}
      options={options}
      required
      error={props.error}
      onChange={props.onChange}
    />
  );
}
