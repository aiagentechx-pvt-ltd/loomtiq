import { dockDoorErrors, type DockDoor, type GateVisit } from '@loomtiq/contracts';
import { LookupSelect, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The select's value for a vehicle that waits for a door. */
const NO_DOOR = 'none';

/** The doors without a vehicle. A vehicle in the list on screen may be newer than the doors. */
export function freeDoorsOf(
  doors: readonly DockDoor[],
  visits: readonly GateVisit[],
): readonly DockDoor[] {
  const takenIds = new Set(visits.map((visit) => visit.dockDoor?.id));
  return doors.filter((door) => door.vehicleOnDoor === null && !takenIds.has(door.id));
}

function useDoorOptions(doors: readonly DockDoor[]) {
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

/** The door for a new gate-in. The vehicle may also come in and wait for one. */
export function GateInDoorSelect(props: {
  freeDoors: readonly DockDoor[];
  /** Null while the vehicle has no door yet. */
  dockDoorId: string | null;
  isLocked: boolean;
  onChange: (dockDoorId: string | null) => void;
}) {
  const t = useMessages();
  const options = useDoorOptions(props.freeDoors);
  return (
    <>
      <span className="lq-section-note" aria-hidden="true">
        {t('gate.dock.label')}
      </span>
      <Select
        aria-label={t('gate.dock.label')}
        width="compact"
        disabled={props.isLocked}
        value={props.dockDoorId ?? NO_DOOR}
        options={[{ value: NO_DOOR, label: t('gate.dock.later') }, ...options]}
        onChange={(chosen) => props.onChange(chosen === NO_DOOR ? null : chosen)}
      />
    </>
  );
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
