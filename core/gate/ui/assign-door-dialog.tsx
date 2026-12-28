import { useState } from 'react';
import { assignDockDoorSchema, type AssignDockDoorInput, type GateVisit } from '@loomtiq/contracts';
import { FormDialog, InlineAlert, LockedFields } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { dockActionName } from './assign-dock-action';
import {
  DockDoorField,
  offeredDoors,
  useDoorRefusalWords,
  type GateDoors,
} from './dock-door-select';
import type { GateApi } from './gate-api';
import { useGateCommand } from './use-gate-command';

export interface AssignDoorDialogProps {
  api: Pick<GateApi, 'assignDockDoor'>;
  visit: GateVisit;
  doors: GateDoors;
  onChanged: () => void;
  onClose: () => void;
}

/** Gives the vehicle a free door, or moves it to another one. */
export function AssignDoorDialog(props: AssignDoorDialogProps) {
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
  const offered = offeredDoors(doors, held?.dockDoorId);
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
      title={dockActionName(t, visit)}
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
