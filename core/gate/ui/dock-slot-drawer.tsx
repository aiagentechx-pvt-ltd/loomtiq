import { useId, useState, type FormEvent } from 'react';
import type { DockSlot } from '@loomtiq/contracts';
import {
  Button,
  ConfirmDialog,
  EntityDrawer,
  formatPlainDate,
  InlineAlert,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { doorName, type DoorNames } from './dock-schedule-bar';
import {
  DockSlotFields,
  doorsToChoose,
  draftOfSlot,
  receiptsToChoose,
  type SlotDraft,
} from './dock-slot-fields';
import type { GateApi } from './gate-api';
import type { ReceiptChoice } from './receipt-picker';
import { useCancelSlot, useSaveSlot } from './use-dock-slot-commands';

/** A new slot for a door, or a slot that is booked. */
export type OpenedSlot =
  { kind: 'new'; dockDoorId: string; slotDate: string } | { kind: 'booked'; slot: DockSlot };

export interface DockSlotDrawerProps {
  api: Pick<GateApi, 'bookDockSlot' | 'changeDockSlot' | 'cancelDockSlot' | 'dockSlot'>;
  opened: OpenedSlot;
  doors: readonly DoorNames[];
  receiptChoices: readonly ReceiptChoice[];
  canEdit: boolean;
  canCancel: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/** The fields a refusal can point to. Any other refusal is said above them. */
const SLOT_FIELDS = [
  'dockDoorId',
  'slotDate',
  'startTime',
  'endTime',
  'expectedReceiptIds',
] as const satisfies readonly (keyof SlotDraft)[];

interface ShownSlot {
  /** Null while a new slot is booked. */
  slot: DockSlot | null;
  draft: SlotDraft;
  /** Somebody else changed the slot after it was opened, and this is how it is now. */
  hasChanged: boolean;
}

function shownAtFirst(opened: OpenedSlot): ShownSlot {
  if (opened.kind === 'booked') {
    return { slot: opened.slot, draft: draftOfSlot(opened.slot), hasChanged: false };
  }
  const { dockDoorId, slotDate } = opened;
  return {
    slot: null,
    draft: { dockDoorId, slotDate, startTime: '', endTime: '', expectedReceiptIds: [] },
    hasChanged: false,
  };
}

/** The slot in the drawer with what was typed, and its commands. */
function useSlotForm(props: DockSlotDrawerProps) {
  const { api, onSaved } = props;
  const [shown, setShown] = useState(() => shownAtFirst(props.opened));
  const { slot } = shown;
  const doors = doorsToChoose(props.doors, slot);
  const receipts = receiptsToChoose(props.receiptChoices, slot);

  async function readAgain() {
    if (!slot) return;
    try {
      const slotNow = await api.dockSlot(slot.id);
      if (!slotNow) return;
      saving.clearFailure();
      cancelling.clearFailure();
      setShown({ slot: slotNow, draft: draftOfSlot(slotNow), hasChanged: true });
    } catch {
      // The refusal stays on the drawer, and the next press is refused and reads again.
    }
  }

  const options = { api, slot, doors, receipts, onSaved, onOutdated: () => void readAgain() };
  const saving = useSaveSlot(options);
  const cancelling = useCancelSlot(options);

  function change(changes: Partial<SlotDraft>) {
    setShown((current) => ({ ...current, draft: { ...current.draft, ...changes } }));
  }

  return { ...shown, doors, receipts, saving, cancelling, change };
}

type SlotForm = ReturnType<typeof useSlotForm>;

/** Why the slot is not as expected: it changed, it is closed, or the last press was not saved. */
function SlotNotices({ slot, hasChanged, saving, cancelling }: SlotForm) {
  const t = useMessages();
  const isOnField = SLOT_FIELDS.some((field) => saving.errors[field] !== undefined);
  const failure = cancelling.failure ?? (isOnField ? null : saving.failure);
  return (
    <>
      {hasChanged ? <InlineAlert tone="warning" title={t('gate.slot.changed')} /> : null}
      {slot?.status === 'arrived' ? (
        <InlineAlert tone="info" title={t('gate.slot.arrived')} />
      ) : null}
      {slot?.status === 'cancelled' ? (
        <InlineAlert tone="info" title={t('gate.slot.cancelled')} />
      ) : null}
      {failure ? <InlineAlert tone="error" title={failure.message} /> : null}
    </>
  );
}

/** Asks once before a slot is cancelled, as it never opens again. */
function CancelSlot({ slot, form }: { slot: DockSlot; form: SlotForm }) {
  const { cancelling, saving } = form;
  const t = useMessages();
  const [isAsking, setIsAsking] = useState(false);

  async function confirm() {
    await cancelling.cancel();
    setIsAsking(false);
  }

  return (
    <>
      <Button danger disabled={saving.isLocked} onClick={() => setIsAsking(true)}>
        {t('gate.slot.cancel')}
      </Button>
      <ConfirmDialog
        open={isAsking}
        titleKey="gate.slot.cancelTitle"
        body={t('gate.slot.cancelBody', {
          door: doorName(slot.dockDoor),
          date: formatPlainDate(slot.slotDate),
          start: slot.startTime,
          end: slot.endTime,
        })}
        danger
        confirmKey="gate.slot.cancel"
        cancelKey="gate.slot.keep"
        busy={cancelling.isBusy}
        onConfirm={() => void confirm()}
        onCancel={() => {
          if (!cancelling.isBusy) setIsAsking(false);
        }}
      />
    </>
  );
}

/** Books a slot, or shows one with what the person may do with it. */
export function DockSlotDrawer(props: DockSlotDrawerProps) {
  const { canEdit, canCancel, onClose } = props;
  const t = useMessages();
  const formId = useId();
  const form = useSlotForm(props);
  const { slot, draft, saving, cancelling } = form;
  const isOpen = slot?.status === 'booked';
  // While it is not known whether the slot was cancelled, only that can be sent again.
  const isReadOnly = slot !== null && (!isOpen || !canEdit || cancelling.held !== null);
  const isBusy = saving.isBusy || cancelling.isBusy;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isReadOnly) saving.save(draft);
  }

  return (
    <EntityDrawer
      open
      mode={slot === null ? 'create' : 'edit'}
      title={
        slot === null
          ? t('gate.slot.createTitle')
          : t('gate.slot.editTitle', { door: doorName(slot.dockDoor) })
      }
      primaryKey={slot === null ? 'gate.slot.book' : 'gate.slot.change'}
      readOnly={isReadOnly}
      formId={formId}
      busy={isBusy}
      onClose={() => {
        if (!isBusy) onClose();
      }}
    >
      <div className="lq-drawer-form">
        <form id={formId} onSubmit={submit} noValidate>
          <SlotNotices {...form} />
          <DockSlotFields
            // Another version of the slot starts with no message of the one before.
            key={slot?.version}
            draft={draft}
            errors={saving.errors}
            doors={form.doors}
            receipts={form.receipts}
            isLocked={isReadOnly || saving.isLocked || cancelling.isLocked}
            onChange={form.change}
          />
        </form>
      </div>
      {isOpen && canCancel ? <CancelSlot slot={slot} form={form} /> : null}
    </EntityDrawer>
  );
}
