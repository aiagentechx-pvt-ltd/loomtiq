import { useState } from 'react';
import { dockSlotLimits, type DockSlot } from '@loomtiq/contracts';
import { LookupSelect, MultiLookupSelect, PlainDateField, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { doorName, type DoorNames } from './dock-schedule-bar';
import { receiptLabel, type ReceiptChoice } from './receipt-picker';

/** What the person typed. An empty text is a field that is not filled in yet. */
export interface SlotDraft {
  dockDoorId: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  expectedReceiptIds: string[];
}

export type SlotFieldErrors = Partial<Record<keyof SlotDraft, string>>;

export function draftOfSlot(slot: DockSlot): SlotDraft {
  return {
    dockDoorId: slot.dockDoor.id,
    slotDate: slot.slotDate,
    startTime: slot.startTime,
    endTime: slot.endTime,
    expectedReceiptIds: slot.expectedReceipts.map((receipt) => receipt.id),
  };
}

/** The doors in use, and the slot's own door when that is no longer in use. */
export function doorsToChoose(
  doors: readonly DoorNames[],
  slot: DockSlot | null,
): readonly DoorNames[] {
  return slot === null || doors.some((door) => door.id === slot.dockDoor.id)
    ? doors
    : [slot.dockDoor, ...doors];
}

/** The receipts that may be booked, and the slot's own when they are not among those. */
export function receiptsToChoose(
  choices: readonly ReceiptChoice[],
  slot: DockSlot | null,
): readonly ReceiptChoice[] {
  const known = new Set(choices.map((choice) => choice.expectedReceiptId));
  const own = (slot?.expectedReceipts ?? []).filter((receipt) => !known.has(receipt.id));
  return [
    ...own.map(({ id, number }) => ({ expectedReceiptId: id, expectedReceiptNumber: number })),
    ...choices,
  ];
}

interface DockSlotFieldsProps {
  draft: SlotDraft;
  errors: SlotFieldErrors;
  doors: readonly DoorNames[];
  receipts: readonly ReceiptChoice[];
  isLocked: boolean;
  onChange: (changes: Partial<SlotDraft>) => void;
}

type ReceiptsFieldProps = Pick<
  DockSlotFieldsProps,
  'draft' | 'errors' | 'receipts' | 'isLocked' | 'onChange'
>;

function ReceiptsField({ draft, errors, receipts, isLocked, onChange }: ReceiptsFieldProps) {
  const t = useMessages();
  const max = dockSlotLimits.expectedReceiptsPerSlotMax;
  const [isOverLimit, setIsOverLimit] = useState(false);
  return (
    <MultiLookupSelect
      name="expectedReceiptIds"
      labelKey="gate.slot.receipts"
      hint={t('gate.slot.receiptsHint', { max })}
      required
      values={draft.expectedReceiptIds}
      options={receipts.map((receipt) => ({
        value: receipt.expectedReceiptId,
        label: receiptLabel(receipt),
      }))}
      error={isOverLimit ? t('gate.slot.tooManyReceipts', { max }) : errors.expectedReceiptIds}
      disabled={isLocked}
      onChange={(ids) => {
        setIsOverLimit(ids.length > max);
        onChange({ expectedReceiptIds: ids.slice(0, max) });
      }}
    />
  );
}

/** The window of a slot, its door and what comes in it. */
export function DockSlotFields(props: DockSlotFieldsProps) {
  const { draft, errors, doors, isLocked, onChange } = props;
  const t = useMessages();
  return (
    <>
      <LookupSelect
        name="dockDoorId"
        labelKey="gate.slot.door"
        required
        value={draft.dockDoorId}
        options={doors.map((door) => ({ value: door.id, label: doorName(door) }))}
        error={errors.dockDoorId}
        disabled={isLocked}
        onChange={(dockDoorId) => onChange({ dockDoorId })}
      />
      <PlainDateField
        name="slotDate"
        labelKey="gate.slot.date"
        required
        value={draft.slotDate}
        error={errors.slotDate}
        disabled={isLocked}
        onChange={(slotDate) => onChange({ slotDate: slotDate ?? '' })}
      />
      <TextField
        name="startTime"
        labelKey="gate.slot.start"
        hint={t('gate.slot.timeHint')}
        required
        value={draft.startTime}
        error={errors.startTime}
        disabled={isLocked}
        onChange={(startTime) => onChange({ startTime })}
      />
      <TextField
        name="endTime"
        labelKey="gate.slot.end"
        hint={t('gate.slot.timeHint')}
        required
        value={draft.endTime}
        error={errors.endTime}
        disabled={isLocked}
        onChange={(endTime) => onChange({ endTime })}
      />
      <ReceiptsField {...props} />
    </>
  );
}
