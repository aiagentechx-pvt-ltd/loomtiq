import { useState } from 'react';
import {
  assignDockDoorSchema,
  type AssignDockDoorInput,
  type DockDoor,
  type GateVisit,
} from '@loomtiq/contracts';
import { Button, FormDialog, InlineAlert, LockedFields, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { DockDoorField, useDoorRefusalWords } from './dock-door-select';
import type { GateApi } from './gate-api';
import { useGateCommand } from './use-gate-command';

/** The doors of the branch as the gate screen uses them. */
export interface GateDoors {
  all: readonly DockDoor[];
  free: readonly DockDoor[];
  canAssign: boolean;
}

export interface DockDoorCellProps {
  api: Pick<GateApi, 'assignDockDoor'>;
  visit: GateVisit;
  doors: GateDoors;
  onChanged: () => void;
}

/** The free doors, and the one of a command without a known result: that one may be taken by now. */
function offeredDoors(doors: GateDoors, held: AssignDockDoorInput | null): readonly DockDoor[] {
  return doors.all.filter((door) => door.id === held?.dockDoorId || doors.free.includes(door));
}

/** Gives the vehicle a free door, or moves it to another one. */
function AssignDoorDialog(props: DockDoorCellProps & { title: string; onClose: () => void }) {
  const { api, visit, doors, onChanged, onClose } = props;
  const t = useMessages();
  const refusalWords = useDoorRefusalWords(doors.all);
  const [chosenId, setChosenId] = useState('');
  const [isDoorMissing, setIsDoorMissing] = useState(false);
  const sending = useGateCommand<AssignDockDoorInput>({
    post: (command) => api.assignDockDoor(command),
    onSaved: () => {
      onClose();
      onChanged();
    },
    onRefused: onChanged,
  });
  const { failure, held } = sending;
  const offered = offeredDoors(doors, held);
  const dockDoorId = offered.some((door) => door.id === chosenId) ? chosenId : '';

  function confirm() {
    if (held) {
      void sending.submit(held);
      return;
    }
    sending.clearFailure();
    setIsDoorMissing(dockDoorId === '');
    if (dockDoorId === '') return;
    const body = { gateVisitId: visit.id, dockDoorId };
    void sending.submit(assignDockDoorSchema.parse({ ...sending.envelopeFor(body), ...body }));
  }

  return (
    <FormDialog
      open
      title={props.title}
      confirmLabel={t('gate.dock.label')}
      busy={sending.isBusy}
      onConfirm={confirm}
      onCancel={() => {
        if (sending.isBusy) return;
        onClose();
        // The last press may have been saved although its answer was lost.
        if (held) onChanged();
      }}
    >
      {failure ? (
        <InlineAlert tone="error" title={refusalWords(failure, failure.command.dockDoorId)} />
      ) : null}
      {offered.length === 0 ? <p>{t('gate.dock.noneFree')}</p> : null}
      <LockedFields isLocked={sending.isLocked}>
        <DockDoorField
          doors={offered}
          dockDoorId={dockDoorId}
          error={isDoorMissing ? t('gate.dock.needed') : undefined}
          onChange={setChosenId}
        />
      </LockedFields>
    </FormDialog>
  );
}

/** The door of a vehicle on site, or that it waits for one, with the action to give or change it. */
export function DockDoorCell(props: DockDoorCellProps) {
  const { visit, doors } = props;
  const t = useMessages();
  const [isAssigning, setIsAssigning] = useState(false);
  const { dockDoor, vehicleRef } = visit;
  const actionName = t(dockDoor ? 'gate.dock.changeFor' : 'gate.dock.assignTo', {
    vehicle: vehicleRef,
  });
  return (
    <>
      {dockDoor ? dockDoor.code : <StatusChip tone="warning">{t('gate.dock.waiting')}</StatusChip>}
      {doors.canAssign ? (
        <div>
          <Button kind="link" aria-label={actionName} onClick={() => setIsAssigning(true)}>
            {t(dockDoor ? 'gate.dock.change' : 'gate.dock.label')}
          </Button>
        </div>
      ) : null}
      {isAssigning ? (
        <AssignDoorDialog {...props} title={actionName} onClose={() => setIsAssigning(false)} />
      ) : null}
    </>
  );
}
