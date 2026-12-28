import type { GateVisit } from '@loomtiq/contracts';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** Assign dock or Change dock, with the vehicle it is for. */
export function dockActionName(t: ReturnType<typeof useMessages>, visit: GateVisit): string {
  return t(visit.dockDoor ? 'gate.dock.changeFor' : 'gate.dock.assignTo', {
    vehicle: visit.vehicleRef,
  });
}

/** The button that gives a vehicle on site a door, or another one. */
export function AssignDockAction(props: {
  visit: GateVisit;
  onAssign: (visit: GateVisit) => void;
}) {
  const { visit, onAssign } = props;
  const t = useMessages();
  return (
    <div>
      <Button kind="link" aria-label={dockActionName(t, visit)} onClick={() => onAssign(visit)}>
        {t(visit.dockDoor ? 'gate.dock.change' : 'gate.dock.label')}
      </Button>
    </div>
  );
}
