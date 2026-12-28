import { useState } from 'react';
import type { DockDoor } from '@loomtiq/contracts';
import { Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { offeredDoors, useDoorOptions, type GateDoors } from './dock-door-select';
import type { useGateInSubmit } from './use-gate-in-submit';

/** The select's value for a vehicle that waits for a door. */
const NO_DOOR = 'none';

/** The door for a new gate-in. The vehicle may also come in and wait for one. */
function GateInDoorSelect(props: {
  doors: readonly DockDoor[];
  /** Null while the vehicle has no door yet. */
  dockDoorId: string | null;
  isLocked: boolean;
  onChange: (dockDoorId: string | null) => void;
}) {
  const t = useMessages();
  const options = useDoorOptions(props.doors);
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

/** The door chosen for the vehicle. One that is taken while the guard types is dropped, and named. */
export function useDoorChoice(doors: GateDoors | undefined) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [takenId, setTakenId] = useState<string | null>(null);
  const isTaken = doors !== undefined && !doors.free.some((door) => door.id === chosenId);
  if (chosenId !== null && isTaken) {
    setTakenId(chosenId);
    setChosenId(null);
  }

  return {
    // Without doors the select is not shown, so no door is sent either.
    dockDoorId: doors ? chosenId : null,
    takenDoor: doors?.all.find((door) => door.id === takenId),
    choose: (dockDoorId: string | null) => {
      setChosenId(dockDoorId);
      setTakenId(null);
    },
  };
}

/** The dock select of the footer. While a gate-in has no known result, it shows the door that one names. */
export function GateInDoor(props: {
  doors: GateDoors;
  choice: ReturnType<typeof useDoorChoice>;
  submitState: ReturnType<typeof useGateInSubmit>;
}) {
  const { doors, choice, submitState } = props;
  const { isHeld, heldDockDoorId } = submitState;
  return (
    <GateInDoorSelect
      doors={offeredDoors(doors, heldDockDoorId)}
      dockDoorId={isHeld ? (heldDockDoorId ?? null) : choice.dockDoorId}
      isLocked={submitState.isLocked}
      onChange={choice.choose}
    />
  );
}
