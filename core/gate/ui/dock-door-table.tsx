import type { DockDoor } from '@loomtiq/contracts';
import { Button, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface DockDoorTableProps {
  doors: readonly DockDoor[];
  /** Without it the rows have no Edit button. */
  onEdit?: (door: DockDoor) => void;
}

function DockDoorRow({ door, onEdit }: { door: DockDoor; onEdit?: (door: DockDoor) => void }) {
  const t = useMessages();
  const isActive = door.status === 'active';
  return (
    <tr>
      <th scope="row">{door.code}</th>
      <td>{door.name}</td>
      <td>
        <StatusChip tone={isActive ? 'success' : 'neutral'} dot>
          {t(isActive ? 'gate.dockDoor.status.active' : 'gate.dockDoor.status.inactive')}
        </StatusChip>
      </td>
      <td>{textOrDash(door.vehicleOnDoor?.vehicleRef ?? null)}</td>
      <td>
        {onEdit ? (
          <Button
            kind="link"
            icon="edit"
            aria-label={t('gate.dockDoor.editNamed', { code: door.code, name: door.name })}
            onClick={() => onEdit(door)}
          >
            {t('gate.dockDoor.edit')}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

/** Each door with its code, name and status, and the vehicle on it now. */
export function DockDoorTable({ doors, onEdit }: DockDoorTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('gate.dockDoor.list')}>
      <thead>
        <tr>
          <th scope="col">{t('gate.dockDoor.column.code')}</th>
          <th scope="col">{t('gate.dockDoor.column.name')}</th>
          <th scope="col">{t('gate.dockDoor.column.status')}</th>
          <th scope="col">{t('gate.dockDoor.column.vehicle')}</th>
          <th scope="col">
            <span className="lq-sr-only">{t('gate.column.actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {doors.map((door) => (
          <DockDoorRow key={door.id} door={door} onEdit={onEdit} />
        ))}
      </tbody>
    </table>
  );
}
