import { useState } from 'react';
import {
  bookDockSlotSchema,
  cancelDockSlotSchema,
  changeDockSlotSchema,
  dockSlotErrors,
  type BookDockSlotInput,
  type CancelDockSlotInput,
  type ChangeDockSlotInput,
  type DockSlot,
} from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import { WriteErrorCode } from '@loomtiq/write/envelope';
import { doorName, type DoorNames } from './dock-schedule-bar';
import type { SlotDraft, SlotFieldErrors } from './dock-slot-fields';
import { fieldErrorsOf } from './field-errors';
import type { GateApi } from './gate-api';
import type { ReceiptChoice } from './receipt-picker';
import { useGateCommand, type GateFailure } from './use-gate-command';

type SlotPlanInput = BookDockSlotInput | ChangeDockSlotInput;

interface DockSlotCommandsOptions {
  api: Pick<GateApi, 'bookDockSlot' | 'changeDockSlot' | 'cancelDockSlot'>;
  /** The slot shown, or null to book a new one. */
  slot: DockSlot | null;
  doors: readonly DoorNames[];
  receipts: readonly ReceiptChoice[];
  onSaved: () => void;
  /** The slot is no longer as it was read. */
  onOutdated: () => void;
}

function isOutdated({ code }: { code: string | null }): boolean {
  return code === WriteErrorCode.conflict || code === dockSlotErrors.dockSlotNotOpen.code;
}

/** What a refused plan says on each field. The door, the time and the receipts are named. */
function useRefusalWords({ doors, receipts }: Pick<DockSlotCommandsOptions, 'doors' | 'receipts'>) {
  const t = useMessages();

  function receiptWords(expectedReceiptIds: readonly string[]): string {
    const numbers = receipts
      .filter((receipt) => expectedReceiptIds.includes(receipt.expectedReceiptId))
      .map((receipt) => receipt.expectedReceiptNumber)
      .join(', ');
    // The refusal does not say which of them has a slot.
    return expectedReceiptIds.length === 1
      ? t('gate.slot.receiptHasSlot', { receipt: numbers })
      : t('gate.slot.receiptsHaveSlot', { receipts: numbers });
  }

  return ({ code, command, fields = [] }: GateFailure<SlotPlanInput>): SlotFieldErrors => {
    const door = doors.find(({ id }) => id === command.dockDoorId);
    if (code === dockSlotErrors.dockSlotOverlap.code && door) {
      const { startTime: start, endTime: end } = command;
      return { startTime: t('gate.slot.taken', { door: doorName(door), start, end }) };
    }
    if (code === dockSlotErrors.expectedReceiptHasOpenSlot.code) {
      return { expectedReceiptIds: receiptWords(command.expectedReceiptIds) };
    }
    return Object.fromEntries(fields.map(({ field, message }) => [field, message]));
  };
}

/** Books a slot or changes the one shown. */
export function useSaveSlot(options: DockSlotCommandsOptions) {
  const { api, slot, onSaved, onOutdated } = options;
  const t = useMessages();
  const refusalWords = useRefusalWords(options);
  const [errors, setErrors] = useState<SlotFieldErrors>({});
  const sending = useGateCommand<SlotPlanInput>({
    post: (command) =>
      'dockSlotId' in command ? api.changeDockSlot(command) : api.bookDockSlot(command),
    onSaved,
    onRefused: (failure) => {
      if (isOutdated(failure)) {
        onOutdated();
        return;
      }
      setErrors(refusalWords(failure));
    },
  });

  function save(draft: SlotDraft) {
    if (sending.held) {
      void sending.submit(sending.held);
      return;
    }
    sending.clearFailure();
    const missing = {
      ...(draft.slotDate === '' ? { slotDate: t('gate.slot.dateNeeded') } : {}),
      ...(draft.expectedReceiptIds.length === 0
        ? { expectedReceiptIds: t('gate.slot.receiptNeeded') }
        : {}),
    };
    const body = slot ? { ...draft, dockSlotId: slot.id, expectedVersion: slot.version } : draft;
    const command = { ...sending.envelopeFor(body), ...body };
    const parsed = (slot ? changeDockSlotSchema : bookDockSlotSchema).safeParse(command);
    setErrors(parsed.success ? {} : { ...fieldErrorsOf(parsed.error), ...missing });
    if (parsed.success) void sending.submit(parsed.data);
  }

  function clearRefusal() {
    sending.clearFailure();
    setErrors({});
  }

  return { ...sending, errors, save, clearRefusal };
}

/** Cancels the slot shown. */
export function useCancelSlot({ api, slot, onSaved, onOutdated }: DockSlotCommandsOptions) {
  const sending = useGateCommand<CancelDockSlotInput>({
    post: (command) => api.cancelDockSlot(command),
    onSaved,
    onRefused: (failure) => {
      if (isOutdated(failure)) onOutdated();
    },
  });

  async function cancel() {
    if (sending.held) {
      await sending.submit(sending.held);
      return;
    }
    if (!slot) return;
    const body = { dockSlotId: slot.id, expectedVersion: slot.version };
    await sending.submit(cancelDockSlotSchema.parse({ ...sending.envelopeFor(body), ...body }));
  }

  return { ...sending, cancel };
}
