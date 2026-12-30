import { useState } from 'react';
import {
  gateStopErrors,
  gateStopReadPaths,
  gateStopResultSchema,
  type GatePassRegisterRow,
  type GateStopReason,
  type GateStopResult,
  type HoldVehicleInput,
  type TurnVehicleAwayInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import type { TextFieldError } from '@loomtiq/mobile-ui';
import { wordsNotice, type Notice, type SendWords } from '../commands/send-failure';
import { useKeptSend, type SendTarget } from '../production/use-kept-send';
import type { ReadDateNow } from '../putaway/putaway-queue';

/** What the guard says about a stop: a reason of the pack, and a note. */
export interface StopWork {
  reason: GateStopReason;
  note: string;
}

const STOP_WORDS: SendWords = {
  forbidden: 'floor.gate.stop.forbidden',
  signedOut: 'floor.receive.action.signedOut',
  unknown: 'floor.receive.action.unknown',
  refusals: { [gateStopErrors.expectedReceiptHeld.code]: 'floor.gate.stop.alreadyHeld' },
};

/** Holds the vehicle at the gate until somebody decides. */
export const holdVehicle: SendTarget<HoldVehicleInput, StopWork, GateStopResult> = {
  path: gateStopReadPaths.stops,
  resultSchema: gateStopResultSchema,
  words: STOP_WORDS,
  kept: new Map(),
};

/** Turns the vehicle away the moment it arrives. */
export const turnVehicleAway: SendTarget<TurnVehicleAwayInput, StopWork, GateStopResult> = {
  path: `${gateStopReadPaths.stops}/turn-away`,
  resultSchema: gateStopResultSchema,
  words: STOP_WORDS,
  kept: new Map(),
};

/** The part of a command that every stop has. */
export interface StopReasonFields {
  commandId: string;
  businessDate: string;
  reasonCode: string;
  note?: string;
}

/** The stop of a pass's vehicle. The handheld has no photo of it, so it names none. */
export const stopOfPass = (pass: GatePassRegisterRow, fields: StopReasonFields) => ({
  ...fields,
  vehicleRef: pass.vehicleRef,
  driverName: pass.driverName,
  expectedReceiptIds: [pass.document.id],
  photoFileIds: [],
});

export interface StopSendOptions<Command> {
  /** Whose stop it is: the employee code with the record. */
  keptUnder: string;
  commandOf: (fields: StopReasonFields) => Command;
  onSaved: () => void;
}

/** One stop from its reason to its answer, sent once per intent (rule 11). */
export function useStopSend<Command>(
  target: SendTarget<Command, StopWork, GateStopResult>,
  { keptUnder, commandOf, onSaved }: StopSendOptions<Command>,
) {
  const keptWork = target.kept.get(keptUnder)?.work;
  const [reason, setReason] = useState(keptWork?.reason);
  const [note, setNote] = useState(keptWork?.note ?? '');
  const [noteError, setNoteError] = useState<TextFieldError>();
  const [notice, setNotice] = useState<Notice | undefined>(
    keptWork && wordsNotice(target.words.unknown),
  );
  const { sending, unanswered, send } = useKeptSend(target, {
    keptUnder,
    onSaved,
    onRefused: () => undefined,
    setNotice,
  });

  const writeNote = (typed: string) => {
    setNote(typed);
    setNoteError(undefined);
  };
  const choose = (chosen: GateStopReason) => {
    setReason(chosen);
    setNoteError(undefined);
  };

  const confirm = async (readDateNow: ReadDateNow) => {
    if (reason === undefined) return;
    const trimmed = note.trim();
    if (reason.noteRequired && trimmed === '') {
      setNoteError({ messageKey: 'floor.gate.stop.noteNeeded' });
      return;
    }
    await send(readDateNow, (businessDate) => ({
      work: { reason, note },
      command: commandOf({
        commandId: newUuidV7(),
        businessDate,
        reasonCode: reason.code,
        note: trimmed === '' ? undefined : trimmed,
      }),
    }));
  };

  const resend = unanswered !== undefined;
  return {
    reason,
    choose,
    note,
    writeNote,
    noteError,
    notice,
    sending,
    /** An earlier send has no answer: a press sends it again as it was. */
    resend,
    isLocked: sending || resend,
    confirm,
  };
}
