import { useState } from 'react';
import type { DockDoor } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PlanTableCard,
  Stack,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DockDoorFormDrawer } from './dock-door-form-drawer';
import { DockDoorTable, type DockDoorTableProps } from './dock-door-table';
import type { GateApi } from './gate-api';
import { useDockDoors, type DockDoorsState } from './use-dock-doors';

const dockDoorCrumbs: Crumb[] = [
  { labelKey: 'nav.administration' },
  { labelKey: 'gate.dockDoor.title' },
];

export interface DockDoorScreenProps {
  api: Pick<GateApi, 'dockDoors' | 'saveDockDoor'>;
  /** Without it the screen only shows the doors. */
  canSave: boolean;
}

/** The loading and failed states, or the list. */
function DockDoorBody(props: {
  state: DockDoorsState;
  onRetry: () => void;
  onEdit: DockDoorTableProps['onEdit'];
}) {
  const { state } = props;
  const t = useMessages();
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return (
      <ErrorState
        titleKey="list.error.load"
        titleVars={{ Entity: t('gate.dockDoor.title') }}
        onRetry={props.onRetry}
      />
    );
  }
  if (state.doors.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="gate.dockDoor.empty" />;
  }
  return (
    <PlanTableCard label={t('gate.dockDoor.list')}>
      <DockDoorTable doors={state.doors} onEdit={props.onEdit} />
    </PlanTableCard>
  );
}

/** The dock doors of the branch, with a drawer to add or change one. */
export function DockDoorScreen({ api, canSave }: DockDoorScreenProps) {
  const t = useMessages();
  const { state, reload } = useDockDoors(api);
  const [editing, setEditing] = useState<{ door: DockDoor | null } | null>(null);
  const [changedDoor, setChangedDoor] = useState<DockDoor | null>(null);

  function open(door: DockDoor | null) {
    setChangedDoor(null);
    setEditing({ door });
  }

  function closeAndReload() {
    setEditing(null);
    reload();
  }

  return (
    <PageFrame
      crumbs={dockDoorCrumbs}
      titleKey="gate.dockDoor.title"
      subtitle={t('gate.dockDoor.subtitle')}
      actions={
        canSave ? (
          <Button primary onClick={() => open(null)}>
            {t('gate.dockDoor.add')}
          </Button>
        ) : null
      }
    >
      <Stack>
        {changedDoor ? (
          <InlineAlert
            tone="warning"
            title={t('gate.dockDoor.changed', { code: changedDoor.code, name: changedDoor.name })}
            onDismiss={() => setChangedDoor(null)}
          />
        ) : null}
        <DockDoorBody state={state} onRetry={reload} onEdit={canSave ? open : undefined} />
      </Stack>
      {editing ? (
        <DockDoorFormDrawer
          api={api}
          door={editing.door}
          // A save whose answer was lost may have changed the list.
          onClose={closeAndReload}
          onSaved={closeAndReload}
          onChangedMeanwhile={(door) => {
            setChangedDoor(door);
            closeAndReload();
          }}
        />
      ) : null}
    </PageFrame>
  );
}
