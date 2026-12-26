import { gateStopErrors, type GateStopReason } from '@loomtiq/contracts';
import { LookupSelect, TextField } from '@loomtiq/ui/form';
import type { useMessages } from '@loomtiq/ui/shell';

export interface StopReasonDraft {
  reasonCode: string;
  note: string;
}

export const emptyStopReason: StopReasonDraft = { reasonCode: '', note: '' };

/** The edition's words for a reason, or its code when the edition no longer lists it. */
export function stopReasonLabel(reasons: readonly GateStopReason[], reasonCode: string): string {
  return reasons.find((reason) => reason.code === reasonCode)?.label ?? reasonCode;
}

/** What the command carries of the reason; a note left empty is not sent. */
export function stopReasonPayload(draft: StopReasonDraft) {
  const note = draft.note.trim();
  return { reasonCode: draft.reasonCode, ...(note === '' ? {} : { note }) };
}

/** What is still missing: a reason, or the note that the chosen reason needs. */
export function stopReasonErrors(
  t: ReturnType<typeof useMessages>,
  draft: StopReasonDraft,
  reasons: readonly GateStopReason[],
): Record<string, string> {
  const reason = reasons.find((entry) => entry.code === draft.reasonCode);
  if (!reason) {
    return { reasonCode: t('gate.stop.reasonNeeded') };
  }
  return reason.noteRequired && draft.note.trim() === ''
    ? { note: gateStopErrors.stopNoteRequired.message }
    : {};
}

/** Why the vehicle is stopped: a reason of the edition, and a note some reasons need. */
export function StopReasonFields(props: {
  reasons: readonly GateStopReason[];
  draft: StopReasonDraft;
  errors: Record<string, string>;
  onChange: (draft: StopReasonDraft) => void;
}) {
  const { reasons, draft, errors } = props;
  const isNoteRequired =
    reasons.find((reason) => reason.code === draft.reasonCode)?.noteRequired ?? false;
  return (
    <>
      <LookupSelect
        labelKey="gate.stop.reason"
        name="reasonCode"
        value={draft.reasonCode}
        options={reasons.map((reason) => ({ value: reason.code, label: reason.label }))}
        required
        error={errors.reasonCode}
        onChange={(reasonCode) => props.onChange({ ...draft, reasonCode })}
      />
      <TextField
        labelKey="gate.stop.note"
        name="note"
        value={draft.note}
        multiline
        required={isNoteRequired}
        optional={!isNoteRequired}
        error={errors.note}
        onChange={(note) => props.onChange({ ...draft, note })}
      />
    </>
  );
}
