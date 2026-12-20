import { allocationBoardWindows, type AllocationBoardQuery } from '@loomtiq/contracts';
import { Button, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type BoardWindow = AllocationBoardQuery['window'];

const windowLabelKeys = {
  next_7_days: 'inventory.allocation.window.next7Days',
  next_14_days: 'inventory.allocation.window.next14Days',
  all: 'inventory.allocation.window.all',
} as const satisfies Record<BoardWindow, string>;

export interface AllocationBoardHeaderActionsProps {
  window: BoardWindow;
  onWindowChange: (window: BoardWindow) => void;
  /** The user holds `inventory.allocation.save`; without it only the window select shows. */
  canAllocate: boolean;
  /** At least one row is ticked. */
  canAutoAllocate: boolean;
  onAutoAllocate: () => void;
}

/** The window select, for everyone, and Auto-allocate selected, for those who may allocate. */
export function AllocationBoardHeaderActions(props: AllocationBoardHeaderActionsProps) {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      <Select
        aria-label={t('inventory.allocation.window')}
        variant="outlined"
        width="compact"
        value={props.window}
        options={allocationBoardWindows.map((value) => ({
          value,
          label: t(windowLabelKeys[value]),
        }))}
        onChange={props.onWindowChange}
      />
      {props.canAllocate ? (
        <Button primary disabled={!props.canAutoAllocate} onClick={props.onAutoAllocate}>
          {t('inventory.allocation.autoAllocate')}
        </Button>
      ) : null}
    </div>
  );
}
