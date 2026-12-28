import { useEffect, useRef, useState } from 'react';
import { DockSchedule, type DockScheduleProps } from './dock-schedule';
import type { DoorNames } from './dock-schedule-bar';
import { DockSlotDrawer, type DockSlotDrawerProps, type OpenedSlot } from './dock-slot-drawer';

export interface DockScheduleCardProps
  extends
    Pick<DockScheduleProps, 'slotDate' | 'canBook' | 'firstHour' | 'unloadingReceiptIds'>,
    Pick<DockSlotDrawerProps, 'receiptChoices' | 'canEdit' | 'canCancel'> {
  api: DockScheduleProps['api'] & DockSlotDrawerProps['api'];
}

/** The dock schedule, with a drawer to book a slot on a door and to open one that is booked. */
export function DockScheduleCard(props: DockScheduleCardProps) {
  const { api, slotDate, canBook, firstHour, unloadingReceiptIds } = props;
  const [drawer, setDrawer] = useState<{
    opened: OpenedSlot;
    doors: readonly DoorNames[];
  } | null>(null);
  /** Counts the drawers closed. After each one the schedule is read again and gets the focus. */
  const [revision, setRevision] = useState(0);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // To the card and not to the bar: a slot that was moved or cancelled has no bar there any more.
    if (revision > 0) card.current?.focus();
  }, [revision]);

  function close() {
    setDrawer(null);
    // Also without a save: one whose answer was lost may have changed the schedule.
    setRevision((count) => count + 1);
  }

  return (
    <div ref={card} tabIndex={-1}>
      <DockSchedule
        api={api}
        slotDate={slotDate}
        canBook={canBook}
        firstHour={firstHour}
        unloadingReceiptIds={unloadingReceiptIds}
        revision={revision}
        onBook={({ id }, doors) =>
          setDrawer({ opened: { kind: 'new', dockDoorId: id, slotDate }, doors })
        }
        onOpenSlot={(slot, doors) => setDrawer({ opened: { kind: 'booked', slot }, doors })}
      />
      {drawer ? (
        <DockSlotDrawer
          api={api}
          opened={drawer.opened}
          doors={drawer.doors}
          receiptChoices={props.receiptChoices}
          canEdit={props.canEdit}
          canCancel={props.canCancel}
          onClose={close}
          onSaved={close}
        />
      ) : null}
    </div>
  );
}
