import type { GateVisit } from '@loomtiq/contracts';
import { Button, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** Assign dock or Change dock, with the vehicle it is for. */
export function dockActionName(t: ReturnType<typeof useMessages>, visit: GateVisit): string {
  return t(visit.dockDoor ? 'gate.dock.changeFor' : 'gate.dock.assignTo', {
    vehicle: visit.vehicleRef,
  });
}

/** The door of a vehicle on site, or that it waits for one, with the action to give or change it. */
export function DockDoorCell(props: {
  visit: GateVisit;
  /** Without it the cell only says where the vehicle is. */
  onAssign?: (visit: GateVisit) => void;
}) {
  const { visit, onAssign } = props;
  const t = useMessages();
  return (
    <>
      {visit.dockDoor ? (
        visit.dockDoor.code
      ) : (
        <StatusChip tone="warning">{t('gate.dock.waiting')}</StatusChip>
      )}
      {onAssign ? (
        <div>
          <Button kind="link" aria-label={dockActionName(t, visit)} onClick={() => onAssign(visit)}>
            {t(visit.dockDoor ? 'gate.dock.change' : 'gate.dock.label')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
