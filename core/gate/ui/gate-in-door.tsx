import { useId, useState } from 'react';
import type { DockDoor } from '@loomtiq/contracts';
import { Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { offeredDoors, useDoorOptions, type GateDoors } from './dock-door-select';
import type { useGateInSubmit } from './use-gate-in-submit';

/** The select's value for a vehicle that waits for a door. */
const NO_DOOR = 'none';

/**
 * Assign dock, turned off: the branch has no docks, or they could not be read. A failed read has no
 * reason line here, because the page already shows the error with its retry.
 */
export function DockSelectOff({ hasReadFailed }: { hasReadFailed: boolean }) {
  const t = useMessages();
  const dockReasonId = useId();
  return (
    <div className="lq-disabled-reason">
      <span className="lq-section-note" aria-hidden="true">
        {t('gate.dock.label')}
      </span>
      <Select
        aria-label={t('gate.dock.label')}
        aria-describedby={hasReadFailed ? undefined : dockReasonId}
        width="compact"
        disabled
        value={NO_DOOR}
        options={[
          { value: NO_DOOR, label: t(hasReadFailed ? 'gate.dock.notRead' : 'gate.dock.none') },
        ]}
      />
      {hasReadFailed ? null : (
        <span id={dockReasonId} className="lq-disabled-reason-text">
          {t('gate.dock.reason')}
        </span>
      )}
    </div>
  );
}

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

/**
 * Assign dock of the footer, left out for a person who may not view the doors. While a gate-in has
 * no known result, it shows the door that one names.
 */
export function GateInDoor(props: {
  canViewDoors: boolean;
  /** The doors; none when the branch has none or they could not be read. */
  doors: GateDoors | undefined;
  hasDoorsReadFailed: boolean;
  choice: ReturnType<typeof useDoorChoice>;
  submitState: ReturnType<typeof useGateInSubmit>;
}) {
  const { doors, choice, submitState } = props;
  if (!props.canViewDoors) return null;
  if (!doors) return <DockSelectOff hasReadFailed={props.hasDoorsReadFailed} />;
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
